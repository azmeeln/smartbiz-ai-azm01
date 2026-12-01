# SmartBiz AI — AZM01

**Intelligent Customer Enquiry Management System**

Borang pertanyaan pelanggan berasaskan web yang menghantar pertanyaan ke workflow n8n, mengklasifikasikan
pertanyaan dengan AI (DeepSeek), menjana draf balasan, dan menyimpan rekod ke Data Table n8n.

> **Skop Release 1:** borang web + analisis AI + penyimpanan rekod. Tiada integrasi WhatsApp, Instagram,
> Facebook Messenger, semakan pesanan, inventori atau penghantaran mesej automatik. Draf balasan adalah
> cadangan untuk semakan manusia — sistem tidak menghantar mesej kepada pelanggan.

---

## 1. Seni bina

```
Pelayar (index.html + style.css + script.js)
        │  POST /api/enquiry  (JSON: name, email, enquiry)
        ▼
Proksi server-side (server.py tempatan / api/enquiry.js di Vercel)
        │  POST webhook n8n  (+ header X-SmartBiz-Secret dalam produksi)
        ▼
n8n: Webhook → Normalize Input → Validate Input → Analyse Enquiry (DeepSeek + Structured Output Parser)
                                      └─(tidak sah)→ Respond Invalid (HTTP 400)
     → Prepare Result → Insert Row (Data Table) → Respond Success (HTTP 200 JSON)
```

Kunci API dan rahsia **tidak pernah** berada dalam fail frontend. Pelayar hanya bercakap dengan proksi
same-origin.

## 2. Fail

| Fail | Peranan |
|---|---|
| `index.html` | Struktur UI (header, borang, panel keputusan, tentang) |
| `style.css` | Gaya responsif gaya SaaS (biru profesional) |
| `script.js` | Validasi, panggilan API, keadaan loading/ralat, salin draf |
| `config.example.js` | Templat konfigurasi awam (disalin ke `config.local.js`) |
| `config.local.js` | Konfigurasi tempatan — **tidak** dimasukkan ke Git |
| `server.py` | Pelayan statik + proksi `POST /api/enquiry` (stdlib Python) |
| `api/enquiry.js` | Proksi produksi serverless (Vercel) dengan Header Auth ke n8n |
| `vercel.json` | Konfigurasi fungsi + header keselamatan |
| `.gitignore` | Menghalang rahsia, konfigurasi tempatan dan data pelanggan |

## 3. Keperluan

- Python 3.9+ (untuk `server.py`) atau mana-mana pelayan statik.
- Workflow n8n `01 - SmartBiz AI Enquiry Processing API AZM01` dengan Data Table `SmartBiz_Enquiries_AZM01`.

## 4. Menjalankan secara tempatan

```bash
cp config.example.js config.local.js     # jika belum ada
SMARTBIZ_UPSTREAM="https://<instans>/webhook-test/smartbiz-ai-azm01-enquiry" python server.py
```

Buka **http://127.0.0.1:8787**.

Nota penting mengenai URL webhook:

- URL `webhook-test/...` hanya hidup selepas **Test workflow** ditekan di editor n8n (mod *listening*).
- URL `webhook/...` (produksi) hanya berfungsi selepas workflow **diterbitkan**.

Jika `SMARTBIZ_UPSTREAM` tidak ditetapkan, proksi memulangkan HTTP 503 dengan mesej yang jelas.

## 5. Kontrak API

Permintaan:

```json
{ "name": "Nama Pelanggan", "email": "pelanggan@contoh.com", "enquiry": "Teks pertanyaan" }
```

Kejayaan (HTTP 200):

```json
{ "success": true, "category": "Sales", "priority": "Normal", "reply": "Draf balasan…" }
```

Input tidak sah (HTTP 400):

```json
{ "success": false, "error": "invalid_input", "message": "…" }
```

Kategori: `Sales`, `Complaint`, `General Enquiry`. Keutamaan: `High`, `Normal`.

## 6. Keselamatan

- Tiada rahsia dalam `index.html`, `style.css`, `script.js` atau `config.example.js`.
- Semua teks AI/pelanggan dipaparkan melalui `textContent` — bukan `innerHTML`.
- Validasi dua lapis: pelayar + proksi + workflow n8n.
- Had saiz badan permintaan (20 KB) di proksi.
- Tamat masa permintaan 45 saat dengan pengendalian `AbortController`.
- Untuk produksi: header `X-SmartBiz-Secret` dihantar oleh proksi server-side sahaja.

## 7. Deploy produksi (Vercel)

**Produksi aktif:** https://smartbiz-ai-azm01.vercel.app

Projek Vercel: `azmeeln/smartbiz-ai-azm01` (dihoskan dari CLI; sambungan GitHub automatik belum disediakan).
Env var produksi (Secret): `N8N_WEBHOOK_URL`, `SMARTBIZ_WEBHOOK_SECRET` — ditetapkan melalui CLI, bukan dalam repo.

```bash
vercel deploy --prod --yes     # deploy produksi
vercel env ls --environment production
```

Proksi produksi ialah `api/enquiry.js`. Ia membaca dua pemboleh ubah persekitaran pelayan:

| Nama | Nilai |
|---|---|
| `N8N_WEBHOOK_URL` | URL webhook produksi n8n (`https://<instans>/webhook/smartbiz-ai-azm01-enquiry`) |
| `SMARTBIZ_WEBHOOK_SECRET` | Nilai yang sama dengan kredensial Header Auth n8n (`X-SmartBiz-Secret`) |

Kedua-duanya ditetapkan melalui dashboard Vercel (Settings → Environment Variables) — **jangan** di-commit
dan **jangan** dimasukkan ke dalam fail frontend.

Webhook n8n mesti menggunakan kredensial **Header Auth** bernama `SmartBiz Webhook Auth AZM01`;
tanpa header yang betul n8n membalas 403 dan proksi memulangkan mesej generik.

## 8. Had yang diketahui

- Ujian hujung-ke-hujung memerlukan webhook n8n aktif (test listener atau produksi).
- Had kadar dalam `api/enquiry.js` ialah **per-instance, dalam memori** — bukan had kadar global.
  Untuk had global sebenar, gunakan storan dikongsi (Vercel KV / Upstash Redis). Sehingga itu,
  API produksi hendaklah kekal terhad.
- Tiada pangkalan data tempatan: semua rekod disimpan dalam Data Table n8n.
