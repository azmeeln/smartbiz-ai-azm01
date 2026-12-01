/**
 * SmartBiz AI — AZM01 production API proxy (Vercel serverless function).
 *
 * Browser → POST /api/enquiry → fungsi ini → webhook produksi n8n (Header Auth)
 *
 * Rahsia HANYA dibaca daripada pemboleh ubah persekitaran pelayan:
 *   N8N_WEBHOOK_URL            URL webhook produksi n8n (https://.../webhook/...)
 *   SMARTBIZ_WEBHOOK_SECRET    nilai header X-SmartBiz-Secret
 *
 * Jangan letak nilai sebenar dalam fail ini, dalam repo, atau dalam aset awam.
 */

'use strict';

const MAX_BODY_BYTES = 20_000;
const MAX_NAME = 120;
const MAX_EMAIL = 160;
const MAX_ENQUIRY = 5000;
const UPSTREAM_TIMEOUT_MS = 25_000;

// Had kadar ringkas dalam memori (best-effort, per-instance).
// BUKAN had kadar global: setiap instance serverless mempunyai memori sendiri.
// Untuk had global sebenar, gunakan storan dikongsi (cth. Vercel KV / Upstash Redis).
const RATE_LIMIT_MAX = 10;          // permintaan
const RATE_LIMIT_WINDOW_MS = 60_000; // setiap 60 saat
const buckets = new Map();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function clientKey(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function rateLimited(key) {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || now - entry.start > RATE_LIMIT_WINDOW_MS) {
    buckets.set(key, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  if (buckets.size > 5000) buckets.clear();
  return entry.count > RATE_LIMIT_MAX;
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.length) {
    try { return JSON.parse(req.body); } catch (e) { return null; }
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    send(res, 405, { success: false, error: 'method_not_allowed',
                     message: 'Hanya permintaan POST diterima.' });
    return;
  }

  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.toLowerCase().includes('application/json')) {
    send(res, 415, { success: false, error: 'unsupported_media_type',
                     message: 'Content-Type mesti application/json.' });
    return;
  }

  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY_BYTES) {
    send(res, 413, { success: false, error: 'payload_too_large',
                     message: 'Permintaan melebihi had saiz.' });
    return;
  }

  if (rateLimited(clientKey(req))) {
    send(res, 429, { success: false, error: 'rate_limited',
                     message: 'Terlalu banyak permintaan. Sila cuba sebentar lagi.' });
    return;
  }

  const data = parseBody(req);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    send(res, 400, { success: false, error: 'invalid_json',
                     message: 'Badan permintaan bukan JSON yang sah.' });
    return;
  }

  const name = String(data.name == null ? '' : data.name).trim();
  const email = String(data.email == null ? '' : data.email).trim();
  const enquiry = String(data.enquiry == null ? '' : data.enquiry).trim();

  if (!name || !email || !enquiry) {
    send(res, 400, { success: false, error: 'invalid_input',
                     message: 'Nama, e-mel dan pertanyaan wajib diisi.' });
    return;
  }
  if (name.length > MAX_NAME || email.length > MAX_EMAIL) {
    send(res, 400, { success: false, error: 'invalid_input',
                     message: 'Nama atau e-mel melebihi had panjang.' });
    return;
  }
  if (!EMAIL_RE.test(email)) {
    send(res, 400, { success: false, error: 'invalid_input',
                     message: 'Format e-mel tidak sah.' });
    return;
  }
  if (enquiry.length > MAX_ENQUIRY) {
    send(res, 400, { success: false, error: 'invalid_input',
                     message: 'Pertanyaan melebihi 5000 aksara.' });
    return;
  }

  const upstream = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.SMARTBIZ_WEBHOOK_SECRET;
  if (!upstream || !secret) {
    console.error('SmartBiz: N8N_WEBHOOK_URL atau SMARTBIZ_WEBHOOK_SECRET belum ditetapkan');
    send(res, 503, { success: false, error: 'not_configured',
                     message: 'Perkhidmatan analisis belum dikonfigurasikan.' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let status = 0;
  let text = '';
  try {
    const response = await fetch(upstream, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-SmartBiz-Secret': secret
      },
      body: JSON.stringify({ name, email, enquiry }),
      signal: controller.signal
    });
    status = response.status;
    text = await response.text();
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    console.error('SmartBiz upstream error:', aborted ? 'timeout' : (err && err.message));
    send(res, aborted ? 504 : 502, { success: false, error: 'upstream_unavailable',
                                     message: 'Perkhidmatan analisis tidak tersedia buat masa ini.' });
    return;
  } finally {
    clearTimeout(timer);
  }

  // Hanya respons yang dijangka dihantar semula; selebihnya dijadikan mesej generik
  // supaya butiran dalaman n8n tidak terdedah kepada pelayar.
  if (status === 200 || status === 400) {
    let payload = null;
    try { payload = JSON.parse(text); } catch (e) { payload = null; }

    if (status === 200 && payload && payload.success === true) {
      send(res, 200, {
        success: true,
        category: String(payload.category || ''),
        priority: String(payload.priority || ''),
        reply: String(payload.reply || '')
      });
      return;
    }
    if (status === 400) {
      send(res, 400, { success: false, error: 'invalid_input',
                       message: 'Input tidak sah. Sila semak nama, e-mel dan pertanyaan anda.' });
      return;
    }
  }

  console.error('SmartBiz upstream status', status, String(text).slice(0, 300));
  if (status === 401 || status === 403) {
    send(res, 502, { success: false, error: 'upstream_auth_failed',
                     message: 'Perkhidmatan analisis menolak permintaan.' });
    return;
  }
  send(res, 502, { success: false, error: 'upstream_unavailable',
                   message: 'Perkhidmatan analisis tidak tersedia buat masa ini.' });
};
