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
const { handleApi, isMobile: isMobileUA, dataKind } = require('./api');

const root = __dirname;
const port = process.env.PORT || 5173;
// Behind a hosting proxy (Render etc.) the visitor's address is in X-Forwarded-For.
const BEHIND_PROXY = !!(process.env.RENDER || process.env.TRUST_PROXY);

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon',
};
const gzCache = new Map(); // file hash -> gzipped bytes

// ---------- admin is for computers only ----------
const isMobile = (req) => isMobileUA(req.headers);
const PC_ONLY_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Lala Boutique · Admin</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:radial-gradient(circle at 30% 20%,#7a2447,#3b0c20);color:#3d2530;padding:20px;box-sizing:border-box}
div{background:#f8f0e5;border-radius:16px;padding:28px;max-width:360px;text-align:center}h1{font:italic 600 30px Georgia,serif;color:#5c1834;margin:0 0 10px}p{line-height:1.5;margin:8px 0}a{color:#5c1834}</style></head>
<body><div><h1>Lala</h1><p><b>The admin panel opens only on a computer.</b></p><p>அட்மின் பேனல் கம்ப்யூட்டரில் மட்டுமே திறக்கும்.</p><p><a href="./">← Back to the shop</a></p></div></body></html>`;

// ---------- helpers ----------
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
// raw request body, at most 12 MB (photo uploads)
function readRaw(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

http.createServer(async (req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (url.startsWith('/api/')) {
    let body;
    try { body = await readRaw(req); } catch { return send(res, 413, { error: 'File is too large.' }); }
    const ip = (BEHIND_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;
    const r = await handleApi({ method: req.method, url, headers: req.headers, body, ip });
    return send(res, r.status, r.json);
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
      ['data', 'scripts', 'supabase', 'netlify', 'node_modules', 'server.js', 'db.js', 'api.js', 'netlify.toml', 'package.json', 'package-lock.json'].includes(top) || rel.endsWith('.md')) {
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
}).listen(port, () => console.log(`Lala Boutique running at http://localhost:${port}  (admin: /admin.html) · data: ${dataKind}`));
