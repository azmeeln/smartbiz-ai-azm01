/**
 * SmartBiz AI — contoh konfigurasi.
 * Salin fail ini kepada config.local.js untuk pembangunan tempatan.
 *
 * JANGAN masukkan sebarang kunci API, token atau rahsia di sini.
 * Fail ini dihantar kepada pelayar — apa-apa di dalamnya adalah awam.
 */
window.SMARTBIZ_CONFIG = {
  // Same-origin: pelayan proksi tempatan (server.py) menghidangkan fail statik
  // dan laluan /api/enquiry sekali.
  apiUrl: "/api/enquiry",

  // Tamat masa permintaan dalam milisaat.
  timeoutMs: 45000
};
