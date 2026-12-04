const f = document.getElementById('f');
const r = document.getElementById('result');

const amountEl = f.elements.amount;
const nameEl = f.elements.name;
const emailEl = f.elements.email;
const descriptionEl = f.elements.description;
const documentTypeEl = document.getElementById('document_type');
const documentEl = document.getElementById('document');
const descriptionCountEl = document.getElementById('description-count');

const NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ\u00C0-\u024F\s]+$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/i;
const MONEY_INPUT_RE = /[^\d.,]/g;

const DOC_PLACEHOLDER = { CPF: '000.000.000-00', CNPJ: '00.000.000/0000-00', CNH: '00000000000' };

// ---------- sanitização ----------
function sanitizeAmount(raw) {
  return String(raw ?? '').replace(MONEY_INPUT_RE, '');
}

function sanitizeName(raw) {
  return String(raw ?? '').replace(/[^A-Za-zÀ-ÖØ-öø-ÿ\u00C0-\u024F\s]/gu, '');
}

function digitsOnly(raw) { return String(raw ?? '').replace(/\D/g, ''); }
function alnumOnly(raw) { return String(raw ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(); }

function unmask(raw) { return String(raw ?? '').replace(/[.\-\/\s]/g, ''); }

function maskCPF(raw) {
  const d = digitsOnly(raw).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

function maskCNPJ(raw) {
  const s = alnumOnly(raw).slice(0, 18);
  return s
    .replace(/^(.{2})(.)/, '$1.$2')
    .replace(/^(.{2})\.(.{3})(.)/, '$1.$2.$3')
    .replace(/\.(.{3})(.{1,4})$/, '.$1/$2')
    .replace(/(.{4})(\d{1,2})$/, '$1-$2');
}

function applyDocumentMask() {
  const type = documentTypeEl.value;
  documentEl.placeholder = DOC_PLACEHOLDER[type] || '';
  if (type === 'CPF') {
    documentEl.value = maskCPF(documentEl.value);
    documentEl.maxLength = 14;
    documentEl.inputMode = 'numeric';
  } else if (type === 'CNH') {
    documentEl.value = digitsOnly(documentEl.value).slice(0, 11);
    documentEl.maxLength = 11;
    documentEl.inputMode = 'numeric';
  } else { // CNPJ
    documentEl.value = maskCNPJ(documentEl.value);
    documentEl.maxLength = 24;
    documentEl.inputMode = 'text';
  }
}

// ---------- validação ----------
function parseMoneyToCents(raw) {
  const s = sanitizeAmount(raw).trim();
  if (!s) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  const sep = Math.max(lastDot, lastComma);

  let intPart = s;
  let fracPart = '';

  if (sep !== -1) {
    intPart = s.slice(0, sep);
    fracPart = s.slice(sep + 1);
    if (/[.,]/.test(fracPart)) return null;          // separador na fração
    intPart = intPart.replace(/[.,]/g, '');           // separadores de milhar
  }

  intPart = intPart.replace(/\D/g, '');
  fracPart = fracPart.replace(/\D/g, '');
  if (intPart === '' && fracPart === '') return null;

  const intCents = (Number(intPart || '0') || 0) * 100;
  const fracCents = Number((fracPart + '00').slice(0, 2)) || 0;
  // arredonda centavo extra se houver mais de 2 casas
  const extra = fracPart.length > 2 ? (Number(fracPart[2]) >= 5 ? 1 : 0) : 0;
  const cents = intCents + fracCents + extra;
  return Number.isFinite(cents) ? cents : null;
}

function isValidName(v) {
  const s = String(v ?? '').trim();
  return s.length > 0 && NAME_RE.test(s);
}

function isValidEmail(v) { return EMAIL_RE.test(String(v ?? '').trim()); }

function isValidDocument(type, value) {
  const raw = unmask(value);
  if (type === 'CPF') return /^\d{11}$/.test(raw);
  if (type === 'CNH') return /^\d{11}$/.test(raw);
  if (type === 'CNPJ') return /^[A-Za-z0-9]{1,18}$/.test(raw) && raw.length <= 18;
  return false;
}

function getDocumentRaw() { return unmask(documentEl.value); }

function validateForm() {
  let ok = true;

  const amountCents = parseMoneyToCents(amountEl.value);
  amountEl.setCustomValidity(amountCents !== null && amountCents > 0 ? '' : 'Informe um valor monetário válido.');
  ok = ok && amountCents !== null && amountCents > 0;

  if (!isValidName(nameEl.value)) { nameEl.setCustomValidity('Informe um nome com letras e espaços.'); ok = false; }
  else nameEl.setCustomValidity('');

  if (!isValidEmail(emailEl.value)) { emailEl.setCustomValidity('E-mail inválido. Use um endereço como nome@dominio.com.br.'); ok = false; }
  else emailEl.setCustomValidity('');

  const docType = documentTypeEl.value;
  if (!isValidDocument(docType, documentEl.value)) { documentEl.setCustomValidity('Documento inválido para o tipo selecionado.'); ok = false; }
  else documentEl.setCustomValidity('');

  if ((descriptionEl.value || '').length > 200) { descriptionEl.setCustomValidity('Máximo 200 caracteres.'); ok = false; }
  else descriptionEl.setCustomValidity('');

  return ok && f.checkValidity();
}

// ---------- eventos ----------
amountEl.addEventListener('beforeinput', (e) => {
  if (e.data && /[^\d.,]/.test(e.data)) e.preventDefault();
});
amountEl.addEventListener('input', () => { amountEl.value = sanitizeAmount(amountEl.value); });
amountEl.addEventListener('paste', (e) => {
  e.preventDefault();
  const text = (e.clipboardData || window.clipboardData).getData('text');
  amountEl.value = sanitizeAmount(amountEl.value + text);
});

nameEl.addEventListener('input', () => { nameEl.value = sanitizeName(nameEl.value); });
nameEl.addEventListener('paste', () => { setTimeout(() => { nameEl.value = sanitizeName(nameEl.value); }, 0); });

descriptionEl.addEventListener('input', () => {
  if (descriptionEl.value.length > 200) descriptionEl.value = descriptionEl.value.slice(0, 200);
  if (descriptionCountEl) descriptionCountEl.textContent = `${descriptionEl.value.length}/200`;
});

documentTypeEl.addEventListener('change', () => { documentEl.value = ''; applyDocumentMask(); });
documentEl.addEventListener('input', applyDocumentMask);
applyDocumentMask();

f.addEventListener('submit', async (e) => {
  e.preventDefault();
  r.hidden = false;

  if (!validateForm()) {
    f.reportValidity();
    return;
  }

  r.textContent = 'Processando…';

  const d = new FormData(f);
  const method = d.get('method');
  const amount_cents = parseMoneyToCents(d.get('amount'));
  const idem = 'checkout-' + Date.now() + '-' + crypto.randomUUID().slice(0, 8);

  try {
    const c = await (await fetch('/charges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idem },
      body: JSON.stringify({
        amount_cents,
        currency: 'BRL',
        method,
        description: (d.get('description') || '').slice(0, 200) || undefined,
        customer: {
          name: (d.get('name') || '').trim(),
          email: (d.get('email') || '').trim(),
          document: getDocumentRaw(),
          document_type: documentTypeEl.value
        }
      })
    })).json();
    if (!c.charge) throw new Error(JSON.stringify(c));

    const p = await (await fetch('/provider/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chargeId: c.charge.id, action: d.get('action') })
    })).json();

    r.innerHTML = `<h2>${p.charge?.id || c.charge.id}</h2><p><b>Status:</b> <span class="status status-${p.charge?.status || c.charge.status}">${p.charge?.status || c.charge.status}</span></p><p><b>Outcome:</b> ${p.outcome}</p><p><b>Idempotency-Key:</b> <code>${idem}</code></p><a class="button" href="/public/support.html?id=${encodeURIComponent(c.charge.id)}">Ver linha do tempo</a>`;
  } catch (err) { r.textContent = 'Erro: ' + err.message; }
});

// A simulação precisa combinar com o método: Pix só mostra ações de Pix, cartão só ações de cartão.
(function syncSimulationOptions() {
  const methodEl = f.elements.method;
  const actionEl = f.elements.action;
  if (!methodEl || !actionEl) return;
  function sync() {
    const method = methodEl.value;
    let firstValid = null;
    Array.from(actionEl.options).forEach((o) => {
      const only = o.dataset.method;
      const ok = !only || only === method;
      o.hidden = !ok;
      o.disabled = !ok;
      if (ok && !firstValid) firstValid = o;
    });
    const current = actionEl.selectedOptions[0];
    if ((!current || current.disabled) && firstValid) actionEl.value = firstValid.value;
  }
  methodEl.addEventListener('change', sync);
  sync();
})();
