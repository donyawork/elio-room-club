// Small shared helpers: escaping, formatting, phone input, toasts.
import { TIMEZONE, LIB } from '../config.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function money(n, opts = {}) {
  const v = Number(n || 0);
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(v) + (opts.noSymbol ? '' : ' ₺');
}

// Dates: "YYYY-MM-DD" values are calendar dates (no timezone); timestamps shown in Istanbul time.
export function parseDay(s) { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); }
export function day(s, locale = 'tr', opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!s) return '';
  return parseDay(s).toLocaleDateString(locale === 'en' ? 'en-GB' : 'tr-TR', { ...opts, timeZone: 'UTC' });
}
export function dateTime(ts, locale = 'tr') {
  return new Date(ts).toLocaleString(locale === 'en' ? 'en-GB' : 'tr-TR', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function dayParts(ts, locale = 'tr') {
  const d = new Date(ts), l = locale === 'en' ? 'en-GB' : 'tr-TR';
  return {
    d: d.toLocaleDateString(l, { timeZone: TIMEZONE, day: 'numeric' }),
    m: d.toLocaleDateString(l, { timeZone: TIMEZONE, month: 'short' }),
    t: d.toLocaleTimeString(l, { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit' }),
    w: d.toLocaleDateString(l, { timeZone: TIMEZONE, weekday: 'long' }),
  };
}

// Turkish mobile → E.164. Mirrors app.norm_phone on the server.
export function normPhone(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.startsWith('0090')) d = d.slice(4);
  if (d.length === 12 && d.startsWith('90')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^5\d{9}$/.test(d) ? '+90' + d : null;
}
export const prettyPhone = (e164) => { const d = String(e164 || '').replace(/^\+90/, ''); return d.length === 10 ? `+90 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}` : e164; };

let toastTimer;
export function toast(msg, { undo, kind } = {}) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.className = 'toast on' + (kind === 'error' ? ' err' : '');
  el.innerHTML = `<span></span>${undo ? '<button type="button">Geri al</button>' : ''}`;
  el.firstChild.textContent = msg;
  if (undo) el.querySelector('button').onclick = async () => { el.classList.remove('on'); await undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), undo ? 7000 : 4000);
}

export async function qrSvg(text) {
  try {
    const mod = await import(LIB.qrcode);
    const qrcode = mod.default || mod;
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
  } catch { return `<p class="qr-fallback">${esc(text)}</p>`; }
}

// Busy state for a button while an async action runs; prevents double taps.
export async function busy(btn, fn) {
  if (!btn || btn.disabled) return;
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
}

// Six separate OTP boxes with paste and auto-advance. Calls onComplete(code).
export function otpBoxes(container, onComplete) {
  container.innerHTML = Array.from({ length: 6 }, (_, i) =>
    `<input inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="${i ? 'off' : 'one-time-code'}" aria-label="${i + 1}">`).join('');
  const boxes = $$('input', container);
  const value = () => boxes.map((b) => b.value).join('');
  const fill = (digits) => { const ds = digits.replace(/\D/g, '').slice(0, 6).split(''); boxes.forEach((b, i) => (b.value = ds[i] || '')); (boxes[ds.length] || boxes[5]).focus(); if (ds.length === 6) onComplete(value()); };
  boxes.forEach((b, i) => {
    b.addEventListener('input', () => {
      const v = b.value.replace(/\D/g, '');
      if (v.length > 1) return fill(v);
      b.value = v;
      if (v && boxes[i + 1]) boxes[i + 1].focus();
      if (value().length === 6) onComplete(value());
    });
    b.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !b.value && boxes[i - 1]) boxes[i - 1].focus(); });
  });
  boxes[0].focus();
  return { clear: () => { boxes.forEach((b) => (b.value = '')); boxes[0].focus(); } };
}
