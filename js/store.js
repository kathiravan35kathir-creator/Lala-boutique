// Lala Boutique — catalogue, bag, language and product artwork (no 3D here).

export const CATS = {
  croptops: { en: 'Crop Tops', ta: 'க்ராப் டாப்ஸ்' },
  anarkali: { en: 'Anarkali Suits', ta: 'அனார்கலி சூட்' },
  sarees: { en: 'Sarees', ta: 'புடவைகள்' },
  shortkurtis: { en: 'Short Kurtis', ta: 'ஷார்ட் குர்தி' },
  kurtisets: { en: 'Kurti Sets', ta: 'குர்தி செட்' },
  pants: { en: 'Pants', ta: 'பேண்ட்ஸ்' },
  new: { en: 'New Arrivals', ta: 'புதிய வரவுகள்' },
  billing: { en: 'Billing', ta: 'பில்லிங்' },
};

// ---------- language ----------
let lang = localStorage.getItem('lala-lang') || null;
export const getLang = () => lang || 'en';
export const hasLang = () => !!lang;
export function setLang(l) { lang = l === 'ta' ? 'ta' : 'en'; localStorage.setItem('lala-lang', lang); document.documentElement.lang = lang; }
if (lang) document.documentElement.lang = lang;

const UI = {
  en: {
    back: 'Back', close: 'Close', addToBag: 'Add to Bag', added: 'Added ✓', size: 'Size', qty: 'Qty', finish: 'Finish Shopping',
    off: 'off', inStock: 'In stock', fewLeft: 'Only {n} left', soldOut: 'Sold out', fabric: 'Fabric', colour: 'Colour', page: 'Page',
    yourBag: 'Your Bag', empty: 'Your bag is empty.', keepShopping: 'Keep Shopping', subtotal: 'Total', items: 'items',
    name: 'Your name', phone: 'Phone number', address: 'Delivery address', note: 'Note for the shop (optional)',
    placeOrder: 'Place Order', placing: 'Placing order…', delivery: 'Delivery charges, if any, are confirmed on WhatsApp.',
    sendWa: 'Send order on WhatsApp', orderNo: 'Order', thanks: 'Thank you!', comingSoon: 'New pieces are arriving soon.',
    chooseSize: 'Please choose a size.', remove: 'Remove', home: 'Home', skip: 'Tap to continue',
    needDetails: 'Please fill in your name and phone number.',
    orderWa: 'Order on WhatsApp', waHow: 'Your WhatsApp opens with the order ready — just tap Send. You can chat with the shop there for any changes.',
    waAgain: "WhatsApp didn't open, or you didn't send it yet? Tap here:",
    about: 'About', aboutEyebrow: 'ABOUT US', walkIn: 'Walk in', chatWa: 'Chat on WhatsApp',
    aboutText: 'Sarees, Anarkali suits, kurtis, kurti sets, crop tops and pants, chosen with care for every occasion. Step inside and our stylists will show you around.',
  },
  ta: {
    back: 'பின்', close: 'மூடு', addToBag: 'பையில் சேர்', added: 'சேர்த்தாச்சு ✓', size: 'அளவு', qty: 'எண்ணிக்கை', finish: 'ஷாப்பிங் முடிந்தது',
    off: 'தள்ளுபடி', inStock: 'கையிருப்பில் உள்ளது', fewLeft: '{n} மட்டுமே உள்ளது', soldOut: 'விற்றுத் தீர்ந்தது', fabric: 'துணி', colour: 'நிறம்', page: 'பக்கம்',
    yourBag: 'உங்கள் பை', empty: 'உங்கள் பை காலியாக உள்ளது.', keepShopping: 'இன்னும் பார்க்கலாம்', subtotal: 'மொத்தம்', items: 'பொருட்கள்',
    name: 'உங்கள் பெயர்', phone: 'போன் நம்பர்', address: 'டெலிவரி முகவரி', note: 'கடைக்கு குறிப்பு (விருப்பம்)',
    placeOrder: 'ஆர்டர் செய்', placing: 'ஆர்டர் அனுப்புகிறது…', delivery: 'டெலிவரி கட்டணம் இருந்தால் வாட்ஸ்அப்பில் உறுதி செய்யப்படும்.',
    sendWa: 'வாட்ஸ்அப்பில் ஆர்டர் அனுப்பு', orderNo: 'ஆர்டர்', thanks: 'நன்றி!', comingSoon: 'புதிய டிசைன்கள் விரைவில் வரும்.',
    chooseSize: 'தயவுசெய்து அளவைத் தேர்ந்தெடுங்கள்.', remove: 'நீக்கு', home: 'முகப்பு', skip: 'தொடர தொடவும்',
    needDetails: 'பெயரும் போன் நம்பரும் கொடுங்கள்.',
    orderWa: 'வாட்ஸ்அப்பில் ஆர்டர் செய்', waHow: 'ஆர்டர் விவரத்துடன் உங்கள் வாட்ஸ்அப் திறக்கும் — Send அழுத்தினால் போதும். மாற்றங்கள் இருந்தால் அங்கேயே கடையுடன் பேசலாம்.',
    waAgain: 'வாட்ஸ்அப் திறக்கவில்லையா, அல்லது இன்னும் அனுப்பவில்லையா? இங்கே தொடவும்:',
    about: 'எங்களைப் பற்றி', aboutEyebrow: 'எங்களைப் பற்றி', walkIn: 'உள்ளே வாங்க', chatWa: 'வாட்ஸ்அப்பில் பேசுங்க',
    aboutText: 'புடவைகள், அனார்கலி சூட், குர்தி, குர்தி செட், க்ராப் டாப்ஸ், பேண்ட்ஸ் — ஒவ்வொரு நிகழ்ச்சிக்கும் கவனமாகத் தேர்ந்தெடுத்தவை. உள்ளே வாங்க, எங்க ஸ்டைலிஸ்ட் உங்களுக்குச் சுற்றிக் காட்டுவாங்க.',
  },
};
export const t = (k, vars = {}) => (UI[getLang()][k] || UI.en[k] || k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
export const catLabel = (id, l = getLang()) => (CATS[id] ? CATS[id][l] : id);

// ---------- money ----------
export const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

// ---------- what the saleswoman says ----------
export function line(kind, d = {}) {
  const ta = getLang() === 'ta';
  switch (kind) {
    case 'welcome': return ta
      ? `வணக்கம்! ${d.shop}-க்கு வரவேற்கிறோம். நான் ${d.name}. இதோ நம்ம ${d.cat} கலெக்ஷன் — ஸ்கிரீன்ல எந்த டிரெஸ்ஸை வேணும்னாலும் தொட்டுப் பாருங்க, அதைப் பத்தி நான் சொல்றேன்.`
      : `Vanakkam! Welcome to ${d.shop}. I'm ${d.name}. Here is our ${d.cat} collection — touch any piece on the screen and I'll tell you all about it.`;
    case 'again': return ta
      ? `மீண்டும் வணக்கம்! நான் ${d.name}. நம்ம ${d.cat} எல்லாம் ஸ்கிரீன்ல இருக்கு, பாருங்க.`
      : `Welcome back! I'm ${d.name}. All our ${d.cat} are on the screen for you.`;
    case 'newWelcome': return ta
      ? `இது நம்ம புதிய வரவுகள்! இந்த சீசனுக்கு வந்த புது டிசைன்கள் எல்லாம் இங்கே. எதையாவது தொட்டுப் பாருங்க.`
      : `These are our New Arrivals — the freshest designs of the season, all in one place. Touch any piece to see it up close.`;
    case 'empty': return ta ? `இந்த பிரிவில் புதிய டிசைன்கள் விரைவில் வரும். மற்ற பிரிவுகளையும் பாருங்க!` : `New pieces for this section are arriving soon. Do have a look at our other sections!`;
    case 'explain': {
      const p = d.p;
      const name = ta && p.nameTa ? p.nameTa : p.name;
      const desc = (ta ? p.descriptionTa : p.description) || p.description || '';
      const save = p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0;
      const sizes = p.sizes && p.sizes.length > 1 ? p.sizes.join(', ') : '';
      if (ta) {
        let s = `இது நம்ம ${name}.`;
        if (p.fabric || p.color) s += ` ${[p.color, p.fabric].filter(Boolean).join(' ')}.`;
        if (desc) s += ` ${desc}`;
        s += ` விலை ${money(p.price)} தான்${save ? ` — ${save}% தள்ளுபடி` : ''}.`;
        if (sizes) s += ` அளவுகள்: ${sizes}.`;
        if (p.stock > 0 && p.stock <= 3) s += ` ${p.stock} பீஸ் தான் மீதி இருக்கு!`;
        if (p.stock === 0) s += ` இப்போ ஸ்டாக் இல்லை, சீக்கிரம் வரும்.`;
        return s;
      }
      let s = `This is our ${name}${p.color || p.fabric ? `, in ${[p.color, p.fabric].filter(Boolean).join(' ')}` : ''}.`;
      if (desc) s += ` ${desc}`;
      s += ` It's just ${money(p.price)}${save ? ` — that's ${save}% off` : ''}.`;
      if (sizes) s += ` Sizes: ${sizes}.`;
      if (p.stock > 0 && p.stock <= 3) s += ` Only ${p.stock} left, so don't wait too long!`;
      if (p.stock === 0) s += ` It's sold out right now, but more are coming soon.`;
      return s;
    }
    case 'added': return ta
      ? `அருமையான தேர்வு! உங்கள் பையில் சேர்த்துட்டேன். இன்னும் பாருங்க, முடிஞ்சதும் "ஷாப்பிங் முடிந்தது" அழுத்துங்க.`
      : `Lovely choice! I've put it in your bag. Keep looking, or tap "Finish Shopping" whenever you're ready.`;
    case 'billing': if (d.wa) return ta
      ? `வணக்கம், பில்லிங்க்கு வாங்க! நான் ${d.name}. உங்க பையை ஸ்கிரீன்ல சரிபார்த்து, விவரங்களைக் கொடுத்து "வாட்ஸ்அப்பில் ஆர்டர் செய்" அழுத்துங்க. உங்க வாட்ஸ்அப்பிலிருந்து நேரா எங்க கடைக்கு ஆர்டர் வரும், அங்கேயே எங்களுடன் பேசலாம்.`
      : `Welcome to billing! I'm ${d.name}. Check your bag on the screen, fill in your details and tap "Order on WhatsApp". Your order comes straight to our shop from your own WhatsApp, and you can chat with us there.`;
      return ta
      ? `வணக்கம், பில்லிங்க்கு வாங்க! நான் ${d.name}. உங்க பையில் உள்ளதை ஸ்கிரீன்ல சரிபார்த்து, உங்க விவரங்களைக் கொடுத்து "ஆர்டர் செய்" அழுத்துங்க.`
      : `Welcome to billing! I'm ${d.name}. Please check your bag on the screen, fill in your details and tap "Place Order".`;
    case 'billingEmpty': return ta ? `உங்க பை இன்னும் காலியா இருக்கு. ஏதாவது பிரிவுக்குப் போய் பாருங்க!` : `Your bag is still empty. Visit any section and pick something you love!`;
    case 'ordered': return ta
      ? `நன்றி ${d.cust}! உங்க வாட்ஸ்அப்பில் ஆர்டர் ${d.id} ரெடியா இருக்கு — Send அழுத்துங்க. மாற்றங்கள் இருந்தா அங்கேயே எங்களுடன் பேசலாம்.`
      : `Thank you, ${d.cust}! Your order ${d.id} is ready in your WhatsApp — just tap Send. If you want any changes, chat with us right there.`;
    case 'orderedNoWa': return ta
      ? `நன்றி ${d.cust}! உங்க ஆர்டர் ${d.id} சேமிக்கப்பட்டது. கடையிலிருந்து விரைவில் அழைப்போம்.`
      : `Thank you, ${d.cust}! Your order ${d.id} is saved. The shop will call you shortly.`;
    default: return '';
  }
}

// ---------- API ----------
export async function loadCatalogue() {
  const [products, settings] = await Promise.all([
    fetch('api/products').then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetch('api/settings').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  return { products, settings: { shopName: 'Lala Boutique', staff: {}, ...settings } };
}
export async function placeOrder(payload) {
  const r = await fetch('api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Could not place the order.');
  return j;
}

// ---------- bag ----------
const listeners = new Set();
let bag = [];
try { bag = JSON.parse(localStorage.getItem('lala-bag') || '[]'); } catch { bag = []; }
const persist = () => { localStorage.setItem('lala-bag', JSON.stringify(bag)); listeners.forEach((f) => f(bag)); };
export const Bag = {
  get items() { return bag; },
  get count() { return bag.reduce((s, i) => s + i.qty, 0); },
  onChange(f) { listeners.add(f); f(bag); },
  add(id, size, qty = 1) {
    const it = bag.find((i) => i.id === id && i.size === size);
    if (it) it.qty = Math.min(20, it.qty + qty); else bag.push({ id, size, qty });
    persist();
  },
  setQty(idx, q) { if (!bag[idx]) return; bag[idx].qty = Math.max(1, Math.min(20, q)); persist(); },
  remove(idx) { bag.splice(idx, 1); persist(); },
  clear() { bag = []; persist(); },
  prune(products) { const n = bag.length; bag = bag.filter((i) => products.some((p) => p.id === i.id)); if (bag.length !== n) persist(); },
};

// ---------- artwork for products without photos ----------
const artCache = new Map();
export function productImage(p, i = 0) {
  if (p.images && p.images[i]) return p.images[i];
  const key = p.id + p.swatch + p.accent + p.category;
  if (artCache.has(key)) return artCache.get(key);
  const W = 480, H = 600, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#fbf5ec'); bg.addColorStop(1, '#efe1cf');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(92,24,52,.06)'; g.beginPath(); g.ellipse(W / 2, H - 46, 170, 20, 0, 0, Math.PI * 2); g.fill();
  const base = p.swatch || '#8e1b3a', acc = p.accent || '#d9aa55', gold = '#d6a556';
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const fabric = (path, col) => {
    g.save(); path(); g.clip();
    const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, shade(col, 0.78)); gr.addColorStop(0.5, col); gr.addColorStop(1, shade(col, 0.72));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,236,190,.55)';
    for (let y = 20; y < H; y += 34) for (let x = (y / 34) % 2 ? 17 : 0; x < W; x += 34) { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); }
    g.restore();
  };
  const band = (y, h, col = acc) => { g.fillStyle = col; g.fillRect(0, y, W, h); g.fillStyle = gold; g.fillRect(0, y, W, 4); g.fillRect(0, y + h - 4, W, 4); };
  g.lineJoin = 'round';
  if (p.category === 'sarees') {
    // folded saree with the pallu draped over
    const body = () => { g.beginPath(); g.roundRect(70, 250, 340, 250, 10); };
    fabric(body, base);
    g.save(); body(); g.clip(); band(450, 50); band(250, 26); g.restore();
    for (let k = 0; k < 4; k++) { g.fillStyle = shade(base, 0.7 - k * 0.04); g.fillRect(70, 500 + k * 10, 340, 8); g.fillStyle = gold; g.fillRect(70, 506 + k * 10, 340, 2); }
    const pallu = () => { g.beginPath(); g.moveTo(140, 90); g.quadraticCurveTo(250, 60, 350, 110); g.lineTo(330, 330); g.quadraticCurveTo(240, 360, 150, 320); g.closePath(); };
    fabric(pallu, acc);
    g.save(); pallu(); g.clip(); g.strokeStyle = gold; g.lineWidth = 3;
    for (let y = 120; y < 340; y += 28) { g.beginPath(); g.moveTo(120, y); g.quadraticCurveTo(250, y - 18, 360, y + 6); g.stroke(); }
    g.restore();
  } else if (p.category === 'pants') {
    const legs = () => { g.beginPath(); g.moveTo(150, 80); g.lineTo(330, 80); g.lineTo(370, 540); g.lineTo(262, 540); g.lineTo(240, 230); g.lineTo(218, 540); g.lineTo(110, 540); g.closePath(); };
    fabric(legs, base);
    g.fillStyle = acc; g.fillRect(150, 80, 180, 34); g.fillStyle = gold; g.fillRect(150, 110, 180, 4);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 3; g.beginPath(); g.moveTo(240, 114); g.lineTo(240, 230); g.stroke();
  } else if (p.category === 'shortkurtis' || p.category === 'kurtisets' || p.category === 'kurtis') {
    const k = () => { g.beginPath(); g.moveTo(180, 70); g.quadraticCurveTo(240, 110, 300, 70); g.lineTo(380, 105); g.lineTo(420, 250); g.lineTo(372, 262); g.lineTo(345, 180); g.lineTo(370, 530); g.lineTo(110, 530); g.lineTo(135, 180); g.lineTo(108, 262); g.lineTo(60, 250); g.lineTo(100, 105); g.closePath(); };
    fabric(k, base);
    g.save(); k(); g.clip(); band(500, 30); g.fillStyle = acc; g.beginPath(); g.moveTo(205, 82); g.lineTo(240, 170); g.lineTo(275, 82); g.closePath(); g.fill(); g.restore();
    g.strokeStyle = gold; g.lineWidth = 4; g.beginPath(); g.moveTo(205, 82); g.lineTo(240, 170); g.lineTo(275, 82); g.stroke();
  } else {
    // crop top / Anarkali: fitted top + flared skirt
    const skirt = () => { g.beginPath(); g.moveTo(170, 200); g.lineTo(310, 200); g.quadraticCurveTo(380, 360, 440, 540); g.quadraticCurveTo(240, 575, 40, 540); g.quadraticCurveTo(100, 360, 170, 200); g.closePath(); };
    fabric(skirt, base);
    g.save(); skirt(); g.clip(); band(480, 80);
    g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 3; for (let x = -160; x <= 160; x += 40) { g.beginPath(); g.moveTo(240 + x * 0.35, 205); g.lineTo(240 + x * 1.25, 560); g.stroke(); }
    g.restore();
    const blouse = () => { g.beginPath(); g.moveTo(180, 70); g.quadraticCurveTo(240, 100, 300, 70); g.lineTo(350, 95); g.lineTo(330, 150); g.lineTo(310, 190); g.lineTo(170, 190); g.lineTo(150, 150); g.lineTo(130, 95); g.closePath(); };
    fabric(blouse, acc);
    g.fillStyle = gold; g.fillRect(166, 186, 148, 10);
  }
  const url = c.toDataURL('image/jpeg', 0.86);
  artCache.set(key, url);
  return url;
}

// ---------- WhatsApp order text ----------
// The customer sends this from their own WhatsApp to the shop's number.
export function whatsappText(order, customer, shop, l = 'en', site = '') {
  const ta = l === 'ta';
  const lines = [
    ta ? `வணக்கம் ${shop}! 🙏 நான் இந்த ஆர்டர் செய்ய விரும்புகிறேன்:` : `Hello ${shop}! 🙏 I'd like to order:`,
    '', `🧾 *${ta ? 'ஆர்டர்' : 'Order'} ${order.id}*`, '',
  ];
  order.items.forEach((i, k) => {
    lines.push(`${k + 1}. *${i.name}*${i.size ? ` (${i.size})` : ''} × ${i.qty} = ${money(i.price * i.qty)}`);
    if (site) lines.push(`   ${site}?p=${i.id}`);
  });
  lines.push('', `*${ta ? 'மொத்தம்' : 'Total'}: ${money(order.total)}*`, '',
    `👤 ${customer.name}`, `📞 ${customer.phone}`);
  if (customer.address) lines.push(`📍 ${customer.address}`);
  if (customer.note) lines.push(`📝 ${customer.note}`);
  lines.push('', ta ? 'தயவுசெய்து ஆர்டரை உறுதி செய்யுங்கள்.' : 'Please confirm my order. Thank you!');
  return lines.join('\n');
}
