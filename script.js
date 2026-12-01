/* SmartBiz AI — AZM01 frontend logic
 * Vanilla JS, no dependencies. All untrusted text rendered with textContent only. */

(function () {
  'use strict';

  var CONFIG = window.SMARTBIZ_CONFIG || {};
  var API_URL = CONFIG.apiUrl || '/api/enquiry';
  var REQUEST_TIMEOUT_MS = Number(CONFIG.timeoutMs) || 45000;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var MAX_ENQUIRY = 5000;

  var form = document.getElementById('enquiry-form');
  var nameInput = document.getElementById('name');
  var emailInput = document.getElementById('email');
  var enquiryInput = document.getElementById('enquiry');
  var submitBtn = document.getElementById('submit-btn');
  var resetBtn = document.getElementById('reset-btn');
  var formStatus = document.getElementById('form-status');
  var charCount = document.getElementById('char-count');

  var resultEmpty = document.getElementById('result-empty');
  var resultContent = document.getElementById('result-content');
  var resultError = document.getElementById('result-error');
  var resultCategory = document.getElementById('result-category');
  var resultPriority = document.getElementById('result-priority');
  var resultReply = document.getElementById('result-reply');
  var copyBtn = document.getElementById('copy-btn');

  function setFieldError(input, message) {
    var hint = form.querySelector('[data-error-for="' + input.id + '"]');
    if (hint) hint.textContent = message || '';
    if (message) {
      input.setAttribute('aria-invalid', 'true');
    } else {
      input.removeAttribute('aria-invalid');
    }
  }

  function clearErrors() {
    [nameInput, emailInput, enquiryInput].forEach(function (el) { setFieldError(el, ''); });
    formStatus.hidden = true;
    formStatus.textContent = '';
    formStatus.className = 'status';
  }

  function showFormStatus(message, kind) {
    formStatus.textContent = message;
    formStatus.className = 'status' + (kind ? ' is-' + kind : '');
    formStatus.hidden = false;
  }

  function validate() {
    var ok = true;
    var name = nameInput.value.trim();
    var email = emailInput.value.trim();
    var enquiry = enquiryInput.value.trim();

    if (!name) { setFieldError(nameInput, 'Sila masukkan nama pelanggan.'); ok = false; }
    else if (name.length > 120) { setFieldError(nameInput, 'Nama terlalu panjang (maksimum 120 aksara).'); ok = false; }
    else setFieldError(nameInput, '');

    if (!email) { setFieldError(emailInput, 'Sila masukkan alamat e-mel.'); ok = false; }
    else if (!EMAIL_RE.test(email)) { setFieldError(emailInput, 'Format e-mel tidak sah. Contoh: nama@contoh.com'); ok = false; }
    else setFieldError(emailInput, '');

    if (!enquiry) { setFieldError(enquiryInput, 'Sila masukkan pertanyaan pelanggan.'); ok = false; }
    else if (enquiry.length > MAX_ENQUIRY) {
      setFieldError(enquiryInput, 'Pertanyaan melebihi ' + MAX_ENQUIRY + ' aksara.');
      ok = false;
    } else setFieldError(enquiryInput, '');

    return ok ? { name: name, email: email, enquiry: enquiry } : null;
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    submitBtn.classList.toggle('is-loading', isLoading);
    submitBtn.querySelector('.btn-label').textContent = isLoading ? 'Menganalisis…' : 'Analisis Pertanyaan';
    resetBtn.disabled = isLoading;
    form.setAttribute('aria-busy', isLoading ? 'true' : 'false');
  }

  function showResult(data) {
    resultEmpty.hidden = true;
    resultError.hidden = true;
    resultContent.hidden = false;

    resultCategory.textContent = data.category || '—';

    var priority = data.priority || '—';
    resultPriority.textContent = priority;
    resultPriority.className = 'badge ' + (priority === 'High' ? 'badge-high' : 'badge-normal');

    resultReply.textContent = data.reply || 'Tiada draf balasan dijana.';
    copyBtn.disabled = !data.reply;
  }

  function showError(title, detail) {
    resultEmpty.hidden = true;
    resultContent.hidden = true;
    resultError.hidden = false;

    resultError.textContent = '';
    var strong = document.createElement('strong');
    strong.textContent = title;
    var p = document.createElement('span');
    p.textContent = detail;
    resultError.appendChild(strong);
    resultError.appendChild(p);

    copyBtn.disabled = true;
  }

  function parseError(payload, status) {
    if (payload && typeof payload === 'object' && payload.message) return payload.message;
    if (status === 400) return 'Input tidak sah. Sila semak nama, e-mel dan pertanyaan anda.';
    if (status === 401 || status === 403) return 'Permintaan tidak dibenarkan oleh pelayan.';
    if (status === 429) return 'Terlalu banyak permintaan. Sila cuba sebentar lagi.';
    if (status >= 500) return 'Pelayan menghadapi masalah. Sila cuba sebentar lagi.';
    return 'Permintaan gagal (HTTP ' + status + ').';
  }

  async function submitEnquiry(values) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);

    try {
      var response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(values),
        signal: controller.signal
      });

      var payload = null;
      try { payload = await response.json(); } catch (e) { payload = null; }

      if (!response.ok) {
        showError('Pertanyaan tidak diproses', parseError(payload, response.status));
        showFormStatus('Permintaan ditolak oleh pelayan. Sila betulkan input.', 'error');
        return;
      }

      if (!payload || payload.success !== true) {
        showError('Respons tidak lengkap', 'Pelayan memulangkan respons yang tidak dijangka.');
        showFormStatus('Respons pelayan tidak sah.', 'error');
        return;
      }

      showResult(payload);
      showFormStatus('Pertanyaan berjaya dianalisis dan direkodkan.', 'success');
    } catch (err) {
      if (err && err.name === 'AbortError') {
        showError('Masa tamat', 'Pelayan mengambil masa terlalu lama untuk membalas. Sila cuba lagi.');
        showFormStatus('Permintaan tamat masa selepas ' + Math.round(REQUEST_TIMEOUT_MS / 1000) + ' saat.', 'error');
      } else {
        showError('Sambungan gagal', 'Tidak dapat menghubungi pelayan. Sila semak sambungan anda dan cuba lagi.');
        showFormStatus('Rangkaian atau pelayan tidak dapat dihubungi.', 'error');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    clearErrors();

    var values = validate();
    if (!values) {
      showFormStatus('Sila lengkapkan medan yang bertanda ralat.', 'error');
      // Jangan biarkan keputusan lama kelihatan seolah-olah milik input yang gagal.
      resultContent.hidden = true;
      resultError.hidden = true;
      resultEmpty.hidden = false;
      var firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    setLoading(true);
    showFormStatus('Menghantar pertanyaan untuk analisis AI…', null);
    try {
      await submitEnquiry(values);
    } finally {
      setLoading(false);
    }
  });

  form.addEventListener('reset', function () {
    clearErrors();
    charCount.textContent = '0';
    resultContent.hidden = true;
    resultError.hidden = true;
    resultEmpty.hidden = false;
    copyBtn.disabled = true;
  });

  enquiryInput.addEventListener('input', function () {
    charCount.textContent = String(enquiryInput.value.length);
  });

  [nameInput, emailInput, enquiryInput].forEach(function (el) {
    el.addEventListener('input', function () {
      if (el.getAttribute('aria-invalid') === 'true') setFieldError(el, '');
    });
  });

  copyBtn.addEventListener('click', async function () {
    var text = resultReply.textContent || '';
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'absolute';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      var previous = copyBtn.textContent;
      copyBtn.textContent = 'Disalin ✓';
      setTimeout(function () { copyBtn.textContent = previous; }, 1800);
    } catch (e) {
      copyBtn.textContent = 'Gagal salin';
      setTimeout(function () { copyBtn.textContent = 'Salin'; }, 1800);
    }
  });
})();
