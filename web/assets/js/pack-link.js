// ELIO ROOM Club — quick linking of event packs: scan 1 green (7…) + 1 cream (5…) + 1 brown (6…), any order.
import { connect } from './lib/api.js';
import { $, esc, toast } from './lib/util.js';
import { errorText } from './lib/errors.js';
import { requireStaff, staffHeader, bindLogout } from './lib/staff-auth.js';

const api = connect('staff');
const root = $('#app');
const me = await requireStaff(api, root, { title: 'Paket bağlama girişi' });
const SLOTS = [['7', 'yesil', 'Yeşil'], ['5', 'krem', 'Krem'], ['6', 'kahve', 'Kahverengi']];
let slots = {}, done = [], busy = false, recent = new Map();

root.innerHTML = `${staffHeader(me, api, 'Paket bağla')}
<div class="wrap" style="max-width:760px">
  <div class="card">
    <h2 style="margin:0 0 6px">Davet paketi bağla</h2>
    <p class="note" style="margin:0 0 14px">Paketin 3 kartını sırayla okutun: <b>yeşil</b>, <b>krem</b>, <b>kahverengi</b> (sıra fark etmez, numaralar aynı olmak zorunda değil). 3 kart okununca paket kendiliğinden bağlanır. İsim gerekmez; kartlar ilk kullanımda etkinleşir.</p>
    <div class="row" style="flex-wrap:nowrap"><input class="search grow" id="q" placeholder="Kartı okutun veya kodu yazıp Enter" autocomplete="off">
      <button class="btn" id="cam" hidden>Kamerayı aç</button></div>
    <video id="vid" playsinline muted hidden style="width:100%;max-height:340px;object-fit:cover;border-radius:16px;margin-top:12px"></video>
    <div id="slots" class="grid3" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px"></div>
    <div id="msg" style="margin-top:12px;min-height:28px"></div>
  </div>
  <div class="card" style="margin-top:14px">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Bu oturumda bağlanan paketler</h3><b id="count" style="font-size:22px">0</b></div>
    <div id="list" style="margin-top:10px"><p class="note" style="margin:0">Henüz yok.</p></div>
  </div>
  <p class="note" style="margin:12px 4px"><a href="/resepsiyon/">← Resepsiyona dön</a></p>
</div>`;
bindLogout(api);

const q = $('#q'); q.focus();
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const t = q.value; q.value = ''; take(t); } });
document.addEventListener('click', (e) => { if (!e.target.closest('input,button,a')) q.focus(); });
drawSlots();

function norm(t) { return String(t || '').trim().toUpperCase().replace(/\s+/g, ''); }
function beep(ok) {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
    o.frequency.value = ok ? 880 : 220; g.gain.value = 0.08; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (ok ? 0.12 : 0.3)); } catch { /* no audio */ }
}
function say(html, kind) { $('#msg').innerHTML = `<div class="${kind === 'err' ? 'alert' : 'benefit'}" style="margin:0;padding:10px 14px">${html}</div>`; }
function drawSlots() {
  $('#slots').innerHTML = SLOTS.map(([, k, label]) => `<div class="card light" style="margin:0;padding:12px;text-align:center;${slots[k] ? 'outline:2px solid #3e4834' : ''}">
    <div class="note">${label}</div><b class="num" style="font-size:18px">${slots[k] ? esc(slots[k]) : '—'}</b></div>`).join('');
}
function take(raw) {
  const code = norm(raw); if (!code) return;
  const now = Date.now(); if (recent.get(code) > now - 2500) return; // the camera sees the same card again and again
  recent.set(code, now);
  if (busy) return;
  const slot = SLOTS.find(([d]) => code.startsWith(d));
  if (!slot) { beep(false); return say(`<strong>${esc(code)}</strong> bir davet kartı değil. Yeşil 7…, krem 5…, kahverengi 6… ile başlar.`, 'err'); }
  if (Object.values(slots).includes(code)) return;
  const k = slot[1];
  if (slots[k]) say(`${slot[2]} kart değiştirildi: ${esc(slots[k])} → <strong>${esc(code)}</strong>`);
  else say(`${slot[2]} okundu: <strong>${esc(code)}</strong>`);
  slots[k] = code; beep(true); drawSlots();
  if (SLOTS.every(([, kk]) => slots[kk])) link();
}
async function link() {
  busy = true;
  const codes = SLOTS.map(([, k]) => slots[k]);
  try {
    await api.giftPackLink(codes);
    done.unshift(codes); slots = {}; drawSlots(); drawList(); beep(true); setTimeout(() => beep(true), 160);
    say(`<strong>✓ Paket bağlandı:</strong> ${codes.map(esc).join(' + ')} — sıradaki paketi okutun.`);
  } catch (x) {
    beep(false); say(`${esc(errorText(x))}<br><span class="note">Okunan kartlar temizlendi; bu paketi baştan okutun.</span>`, 'err');
    slots = {}; drawSlots(); recent.clear();
  } finally { busy = false; q.focus(); }
}
function drawList() {
  $('#count').textContent = done.length;
  $('#list').innerHTML = done.map((c, i) => `<div class="row" style="justify-content:space-between;padding:6px 0;border-top:1px solid #0001;flex-wrap:nowrap">
    <span class="num">${done.length - i}. ${c.map(esc).join(' + ')}</span><button class="link" data-undo="${i}">geri al</button></div>`).join('') || '<p class="note" style="margin:0">Henüz yok.</p>';
  $('#list').querySelectorAll('[data-undo]').forEach((b) => (b.onclick = async () => {
    const c = done[Number(b.dataset.undo)];
    try { await api.giftPackUnlink(c[0]); done.splice(Number(b.dataset.undo), 1); c.forEach((x) => recent.delete(x)); drawList(); toast('Bağlantı geri alındı; kartlar serbest.'); }
    catch (x) { toast(errorText(x), { kind: 'error' }); }
    q.focus();
  }));
}

// camera: keeps scanning until closed
async function qrReader() {
  if ('BarcodeDetector' in window) {
    try { if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) { const det = new BarcodeDetector({ formats: ['qr_code'] }); return async (vid) => (await det.detect(vid).catch(() => []))[0]?.rawValue; } } catch { /* fall through */ }
  }
  if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/assets/vendor/jsQR.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  return async (vid) => {
    const w = vid.videoWidth, h = vid.videoHeight; if (!w) return null;
    const k = Math.min(1, 720 / Math.max(w, h)); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    cx.drawImage(vid, 0, 0, cv.width, cv.height);
    return window.jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' })?.data;
  };
}
let stream = null;
if (navigator.mediaDevices?.getUserMedia) {
  const cam = $('#cam'); cam.hidden = false;
  cam.onclick = async () => {
    const vid = $('#vid');
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; vid.hidden = true; cam.textContent = 'Kamerayı aç'; return q.focus(); }
    try {
      const [s, read] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }), qrReader()]);
      stream = s; vid.srcObject = s; vid.hidden = false; await vid.play(); cam.textContent = 'Kamerayı kapat';
      const loop = async () => { if (!stream) return; const t = await read(vid).catch(() => null); if (t) take(t); setTimeout(loop, 150); };
      loop();
    } catch { toast('Kamera açılamadı. Tarayıcıda kamera iznini kontrol edin.', { kind: 'error' }); }
  };
}
