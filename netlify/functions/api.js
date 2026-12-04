// Netlify Function: runs the shop's API (/api/* is sent here by netlify.toml).
// Data: Supabase when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set in Netlify's environment
// variables; otherwise read-only (products from data/products.json, orders go only to WhatsApp).
process.env.LALA_SERVERLESS = '1';
const { handleApi } = require('../../api');

exports.handler = async (event) => {
  const headers = {};
  for (const [k, v] of Object.entries(event.headers || {})) headers[k.toLowerCase()] = v;
  let url = String(event.path || '').replace(/^\/\.netlify\/functions\/api/, '');
  if (!url.startsWith('/api/')) url = '/api' + (url.startsWith('/') ? url : '/' + url);
  try { url = decodeURIComponent(url); } catch { return { statusCode: 400, body: 'Bad request' }; }
  const body = event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : null;
  const ip = headers['x-nf-client-connection-ip'] || String(headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const r = await handleApi({ method: event.httpMethod, url, headers, body, ip });
  return {
    statusCode: r.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(r.json),
  };
};
