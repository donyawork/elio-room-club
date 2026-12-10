// ELIO ROOM Club — reception panel
import { connect } from './lib/api.js';
import { $, $$, esc, money, day, dateTime, prettyPhone, toast, busy } from './lib/util.js';
import { errorText } from './lib/errors.js';
import { requireStaff, staffHeader, bindLogout } from './lib/staff-auth.js';

const api = connect('staff');
const root = $('#app');
const fail = (e) => toast(errorText(e), { kind: 'error' });
let current = null, results = [], searchSeq = 0, gift = null;
const looksLikeCode = (t) => /^[A-Za-z0-9*\- ]{6,40}$/.test(t.trim()) && /\d/.test(t); // gift codes: 1001-KMT, 1001 kmt, 1001KMT

const me = await requireStaff(api, root, { title: 'Resepsiyon girişi' });
render();

function render() {
  root.innerHTML = `${staffHeader(me, api, 'Resepsiyon')}
  <div class="wrap"><div class="cols">
    <div>
      <div class="row" style="flex-wrap:nowrap"><input class="search grow" id="q" placeholder="QR okut veya telefon, isim, üye no, kart kodu yaz" autocomplete="off" aria-label="Müşteri ara">
        <button class="btn ghost" id="cam" hidden title="Kamerayla QR okut" aria-label="Kamerayla QR okut">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M7 12h10"/></svg></button></div>
      <p class="note" style="margin:8px 2px 0">USB QR okuyucu klavye gibi yazar; imleç bu kutudayken kartı okutmak yeterli.</p>
      <div class="results" id="res"></div>
      <video id="vid" playsinline muted hidden style="width:100%;border-radius:16px;margin-top:12px"></video>
      <div class="card" style="margin-top:18px"><h3>Yeni müşteri</h3>
        <form id="nc" class="stack" novalidate>
          <div><label for="nn">Ad soyad</label><input id="nn" autocomplete="off"></div>
          <div><label for="np">Telefon</label><input id="np" inputmode="tel" placeholder="05xx xxx xx xx"></div>
          <div><label for="nb">Doğum günü (isteğe bağlı)</label><input id="nb" type="date"></div>
          <p class="err-text" id="ne"></p><button class="btn">Üye oluştur</button></form>
        <p class="note" style="margin:10px 0 0">Müşteri aynı numarayla uygulamaya girince bu kayıt ona bağlanır.</p></div>
    </div>
    <div id="profile" class="card"><p class="note" style="margin:0">Bir müşteri seçin ya da QR okutun.</p></div>
  </div></div>`;
  bindLogout(api);
  const q = $('#q'); q.focus();
  let timer;
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => search(q.value), 220); });
  q.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    clearTimeout(timer); await search(q.value);
    openBest(q.value);
  });
  $('#res').addEventListener('click', (e) => {
    const gb = e.target.closest('[data-giftcode]'); if (gb && gift) return renderGift(gift);
    const nb = e.target.closest('[data-newgift]'); if (nb) return renderGift({ code: nb.dataset.newgift, state: 'new' });
    const b = e.target.closest('[data-id]'); if (b) openCustomer(b.dataset.id);
  });
  $('#nc').onsubmit = createCustomer;
  if (navigator.mediaDevices?.getUserMedia) { $('#cam').hidden = false; $('#cam').onclick = scanWithCamera; }
}

async function search(text) {
  const seq = ++searchSeq, box = $('#res');
  if (text.trim().length < 2) { box.innerHTML = ''; results = []; gift = null; return; }
  try {
    const [r, g] = await Promise.all([api.search(text), looksLikeCode(text) ? api.giftLookup(text).catch(() => null) : null]);
    if (seq !== searchSeq) return;
    results = r.results; gift = g;
    box.innerHTML = (g ? `<button data-giftcode="${esc(g.code)}"><span class="dot" style="background:#B8995C"></span><span class="grow"><b>Hediye kartı</b><span class="note"> · ${esc(g.code)}</span></span><span class="pill">${esc(giftStateLabel(g))}</span></button>` : '') + results.map((c) => `<button data-id="${esc(c.id)}" ${current === c.id ? 'aria-current="true"' : ''}><span class="dot tier-${esc(c.tier || 'NONE')}"></span>
      <span class="grow"><b>${esc(c.full_name)}</b><span class="note"> · ${esc(c.member_id)} · …${esc(c.phone_last4)}</span></span><span class="pill">${esc(c.tier_name || 'Üye')}</span></button>`).join('')
      || (g ? '' : !r.card && looksLikeCode(text) && /[A-Za-z]/.test(text) ? `<button data-newgift="${esc(text.trim())}"><span class="dot" style="background:#B8995C"></span><span class="grow"><b>Kayıtlı olmayan kod</b><span class="note"> · yeni hediye kartı olarak sat</span></span></button>` : r.card ? `<div class="card light">Boş kart <b>${esc(r.card.code)}</b>${r.card.status === 'revoked' ? ' (iptal)' : ''}. Bağlamak için müşteriyi açıp "Kart bağla"ya basın.</div>`
                 : '<p class="note">Bulunamadı. Yeni müşteri olarak ekleyebilirsiniz.</p>');
  } catch (e) { fail(e); }
}

function openBest(text) {
  if (gift && !results.length) return renderGift(gift);
  if (results.length === 1) return openCustomer(results[0].id);
  if (!results.length && $('#res [data-newgift]')) renderGift({ code: text.trim(), state: 'new' });
}

async function openCustomer(id) {
  current = id; delete $('#profile').dataset.gift;
  $$('#res [data-id]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === id)));
  const p = $('#profile');
  p.innerHTML = '<div class="skeleton" style="height:320px"></div>';
  try { renderProfile(await api.customer(id)); } catch (e) { p.innerHTML = `<p class="err-text">${esc(errorText(e))}</p>`; }
}
const reload = () => current && openCustomer(current);

function renderProfile(d) {
  const p = d.profile, m = d.membership, tier = m.tier, key = tier?.key || 'NONE';
  const nextA = d.appointments[0];
  $('#profile').innerHTML = `
    <div class="row"><span class="dot tier-${key}" style="width:18px;height:18px"></span>
      <div class="grow"><div class="big">${esc(p.full_name)}</div>
        <div class="note">${esc(p.member_id)} · ${esc(prettyPhone(p.phone))}${d.last_visit ? ' · son ziyaret ' + esc(day(d.last_visit)) : ''} · ${p.has_app ? 'uygulamada' : 'uygulamaya girmedi'}</div></div>
      <span class="pill" style="font-size:14px">${esc(tier?.name_tr || 'Üye')}</span></div>
    <div class="benefit">${tier ? `<span class="note">Dr Clinic'te uygulanacak</span><b>${esc(tier.benefit_tr)}</b>` : '<b>Henüz seviye yok</b>'}
      <span class="note">Son ${m.window_months} ay: ${money(m.spend)}${m.next ? ` · ${esc(m.next.name_tr)} için ${money(m.next.remaining)} kaldı` : ''}</span></div>
    ${d.birthday_soon ? `<div class="alert">Doğum günü yakın: ${esc(day(p.birthday, 'tr', { day: 'numeric', month: 'long' }))}${d.gifts.some((g) => g.kind === 'birthday') ? ' · doğum günü hediyesi hazır' : ''}</div>` : ''}
    ${p.referred_by || d.referrals ? `<p class="note" style="margin:0 0 12px">${p.referred_by ? `Davet eden: <button class="link" data-open="${esc(p.referred_by.id)}">${esc(p.referred_by.full_name)}</button>` : ''}${p.referred_by && d.referrals ? ' · ' : ''}${d.referrals ? `${d.referrals} arkadaş davet etti` : ''}</p>` : ''}
    <div class="grid2">
      <div class="card light"><h3>Kredi: ${money(d.credit)}</h3>
        <form id="cu" class="row" style="flex-wrap:nowrap"><input id="cua" type="number" min="1" step="0.01" inputmode="decimal" placeholder="Tutar" aria-label="Düşülecek tutar"><button class="btn sm">Krediden düş</button></form>
        <details style="margin-top:10px"><summary class="link">Paket / kredi yükle</summary>
          <form id="cl" class="stack" style="margin-top:8px"><div class="grid2"><input id="clp" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Ödenen ₺" aria-label="Ödenen">
          <input id="clc" type="number" min="1" step="0.01" inputmode="decimal" placeholder="Yüklenecek ₺" aria-label="Yüklenecek kredi"></div>
          <button class="btn ghost sm">Yükle</button><p class="note" style="margin:0">Paket satışı Dr Clinic'te faturalanır; burada sadece bakiye tutulur.</p></form></details>
        ${d.ledger.length ? `<div style="margin-top:12px">${d.ledger.slice(0, 5).map((l) => `<div class="row note" style="justify-content:space-between;padding:4px 0;flex-wrap:nowrap">
          <span>${esc(dateTime(l.created_at))} · ${{ load: 'yükleme', use: 'kullanım', reversal: 'geri alma', adjust: 'düzeltme' }[l.kind]}</span>
          <span class="num">${l.amount > 0 ? '+' : ''}${money(l.amount)}${l.kind !== 'reversal' && !l.reversed ? ` <button class="link" data-rev="${esc(l.id)}">geri al</button>` : ''}</span></div>`).join('')}</div>` : ''}
      </div>
      <div class="card light"><h3>Hediyeler</h3>${d.gifts.map((g) => `<div class="row" style="margin-bottom:10px"><span class="grow"><span class="pill" style="margin-inline-end:6px">${{ birthday: 'Doğum günü', referral: 'Davet', tier: 'Seviye', campaign: 'Kampanya', manual: 'Hediye' }[g.kind] || 'Hediye'}</span>${esc(g.title_tr)}${g.expires_on ? `<br><span class="note">son gün ${esc(day(g.expires_on))}</span>` : ''}</span>
          <button class="btn sm" data-gift="${esc(g.id)}">Kullandır</button></div>`).join('') || '<p class="note" style="margin:0">Kullanılmamış hediye yok.</p>'}</div>
    </div>
    <div class="card light" style="margin-top:12px"><h3>Randevu</h3><p class="note" style="margin:0">${nextA ? esc(dateTime(nextA.starts_at)) + ' · ' + esc(nextA.service || '') + (nextA.staff ? ' · ' + esc(nextA.staff) : '') : 'Planlanmış randevu yok.'}</p></div>
    <div class="card light" style="margin-top:12px"><h3>Fiziksel kart</h3>
      ${d.cards.map((k) => `<div class="row" style="margin-bottom:8px"><span class="grow num">${esc(k.code)}</span><button class="link" data-revoke="${esc(k.code)}">kaybolduysa iptal et</button></div>`).join('') || '<p class="note">Bağlı kart yok.</p>'}
      <form id="kb" class="row" style="flex-wrap:nowrap"><input id="kbc" placeholder="Yeni kartın kodunu okut" aria-label="Kart kodu" autocomplete="off"><button class="btn ghost sm">Kart bağla</button></form></div>`;

  $('#cu').onsubmit = (e) => { e.preventDefault(); const v = Number($('#cua').value);
    busy($('#cu .btn'), async () => { try { const r = await api.useCredit(p.id, v); toast(`${money(v)} krediden düşüldü · kalan ${money(r.balance)}`, { undo: () => undo(r.entry_id) }); reload(); } catch (x) { fail(x); } }); };
  $('#cl').onsubmit = (e) => { e.preventDefault(); const paid = $('#clp').value === '' ? null : Number($('#clp').value), credit = Number($('#clc').value);
    busy($('#cl .btn'), async () => { try { const r = await api.loadCredit(p.id, credit, paid); toast(`${money(credit)} kredi yüklendi`, { undo: () => undo(r.entry_id) }); reload(); } catch (x) { fail(x); } }); };
  $$('[data-rev]').forEach((b) => (b.onclick = () => undo(b.dataset.rev)));
  $$('#profile [data-open]').forEach((b) => (b.onclick = () => openCustomer(b.dataset.open)));
  $$('[data-gift]').forEach((b) => (b.onclick = () => busy(b, async () => {
    try { await api.useGift(b.dataset.gift); toast('Hediye kullanıldı', { undo: async () => { try { await api.undoGift(b.dataset.gift); reload(); } catch (x) { fail(x); } } }); reload(); } catch (x) { fail(x); } })));
  $$('[data-revoke]').forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'emin misiniz? tekrar basın'; return; }
    try { await api.revokeCard(b.dataset.revoke); toast('Kart iptal edildi'); reload(); } catch (x) { fail(x); }
  }));
  $('#kb').onsubmit = (e) => { e.preventDefault();
    busy($('#kb .btn'), async () => { try { const r = await api.assignCard(p.id, $('#kbc').value); toast(`Kart bağlandı: ${r.code}`); reload(); } catch (x) { fail(x); } }); };
}

async function undo(entryId) {
  try { const r = await api.reverseCredit(entryId); toast(`Geri alındı · bakiye ${money(r.balance)}`); reload(); } catch (x) { fail(x); }
}

async function createCustomer(e) {
  e.preventDefault();
  busy($('#nc .btn'), async () => {
    try {
      const r = await api.createCustomer($('#nn').value, $('#np').value, $('#nb').value);
      toast(r.created ? 'Üye oluşturuldu' : 'Bu numara zaten kayıtlı; profil açıldı');
      $('#nc').reset(); $('#ne').textContent = '';
      openCustomer(r.id);
    } catch (x) { $('#ne').textContent = errorText(x); }
  });
}

// QR from the camera. Chrome on Mac/Android has a built-in reader; everywhere else (Windows, Safari) we load jsQR (local copy).
async function qrReader() {
  if ('BarcodeDetector' in window) {
    try {
      if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        const det = new BarcodeDetector({ formats: ['qr_code'] });
        return async (vid) => (await det.detect(vid).catch(() => []))[0]?.rawValue;
      }
    } catch { /* fall through */ }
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

async function scanWithCamera() {
  const vid = $('#vid');
  try {
    const [stream, read] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }), qrReader()]);
    vid.srcObject = stream; vid.hidden = false; await vid.play();
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); vid.hidden = true; $('#q').focus(); };
    const loop = async () => {
      if (vid.hidden) return;
      const text = await read(vid).catch(() => null);
      if (text) { stop(); $('#q').value = text; await search(text); openBest(text); return; }
      setTimeout(loop, 120);
    };
    vid.onclick = stop; loop();
  } catch (x) { toast('Kamera açılamadı. Tarayıcıda kamera iznini kontrol edin.', { kind: 'error' }); }
}

// ----------------------------------------------------------------- gift cards (bearer, not tied to a customer)
function giftStateLabel(g) {
  return { new: 'Yeni kart', inactive: 'Satılmamış', active: `Bakiye ${money(g.balance)}`, empty: 'Bitti', expired: 'Süresi doldu', void: 'İptal' }[g.state] || g.state;
}
function renderGift(g) {
  current = null; $$('#res [data-id]').forEach((b) => b.setAttribute('aria-current', 'false'));
  const box = $('#profile'); box.dataset.gift = g.code;
  const kind = { activate: 'Etkinleştirildi', redeem: 'Harcandı', reverse: 'Geri alındı', void: 'İptal' };
  const head = `<div class="row"><span class="ico-badge" style="width:46px;height:46px">${GIFT_ICON}</span>
    <div class="grow"><div class="big">Hediye kartı</div><div class="note num">${esc(g.code)}</div></div>
    <span class="pill gift-${esc(g.state)}" style="font-size:14px">${esc(giftStateLabel(g))}</span></div>`;
  let body = '';
  if (g.state === 'inactive' || g.state === 'new') body = `<div class="benefit"><b>${g.state === 'new' ? 'Bu kart ilk kez okutuldu.' : 'Bu kart henüz satılmadı.'}</b><span class="note">${g.state === 'new' ? 'Etkinleştirince sisteme kaydedilir. ' : ''}Satışı önce Dr Clinic'te "Hediye Kartı Satışı" olarak kaydedin, sonra tutarı yazıp etkinleştirin.</span></div>
    <form id="ga" class="stack"><label for="gaa">Kart tutarı ₺</label>
      <input id="gaa" type="number" min="1" step="1" inputmode="numeric" placeholder="örn. 2000">
      <div class="row gift-quick">${[1000, 2000, 3000, 5000].map((v) => `<button type="button" class="btn sm ghost" data-q="${v}">${money(v)}</button>`).join('')}</div>
      <label for="gah">Kime verildi <span class="note">(isteğe bağlı)</span></label>
      <input id="gah" maxlength="80" autocomplete="off" placeholder="Ad soyad">
      <button class="btn">Etkinleştir</button></form>`;
  else if (g.state === 'active') body = `<div class="benefit"><span class="note">Kullanılabilir bakiye</span><b style="font-size:30px">${money(g.balance)}</b>
      <span class="note">İlk tutar ${money(g.initial_amount)}${g.expires_at ? ` · son gün ${esc(day(g.expires_at))}` : ''}</span></div>
    ${holderRow(g)}
    <form id="gr" class="stack"><label for="gra">Harcanacak tutar ₺</label>
      <div class="row" style="flex-wrap:nowrap"><input id="gra" type="number" min="1" step="0.01" inputmode="decimal" placeholder="Hizmet tutarı"><button class="btn">Karttan düş</button></div>
      <button type="button" class="link" id="grall" style="justify-self:start">Bakiyenin tamamını kullan (${money(g.balance)})</button>
      <p class="note" style="margin:0">Dr Clinic'te ödeme türünü "Hediye Kartı" seçin. Hizmet bakiyeden pahalıysa farkı müşteri öder.</p></form>`;
  else body = holderRow(g) + `<div class="alert">${g.state === 'empty' ? 'Kartın bakiyesi bitti; tekrar kullanılamaz.' : g.state === 'expired' ? `Kartın süresi ${esc(day(g.expires_at))} tarihinde doldu.` : 'Bu kart iptal edilmiş.'}</div>`;
  const hist = (g.history || []).map((t) => `<div class="row note" style="justify-content:space-between;padding:5px 0;flex-wrap:nowrap">
      <span>${esc(dateTime(t.at))} · ${kind[t.kind] || t.kind}${t.staff ? ' · ' + esc(t.staff) : ''}${t.reversed ? ' · <i>geri alındı</i>' : ''}</span>
      <span class="num">${t.amount > 0 ? '+' : ''}${money(t.amount)}</span></div>`).join('');
  box.innerHTML = head + body + (hist ? `<div class="card light" style="margin-top:14px"><h3>Hareketler</h3>${hist}<p class="note" style="margin:8px 0 0">Yanlış bir işlem olursa yönetici geri alabilir.</p></div>` : '');
  const after = (r, msg) => { toast(msg); gift = r; renderGift(r); const q = $('#q'); q.value = ''; q.focus(); };
  bindHolder(g, after);
  if (g.state === 'inactive' || g.state === 'new') {
    $$('[data-q]').forEach((b) => (b.onclick = () => { $('#gaa').value = b.dataset.q; $('#gaa').focus(); }));
    $('#ga').onsubmit = (e) => { e.preventDefault(); const v = Number($('#gaa').value); if (!(v > 0)) return $('#gaa').focus();
      busy($('#ga > .btn'), async () => { try { after(await api.giftSell(g.code, v, $('#gah').value, g.state === 'new'), `Kart etkinleştirildi · ${money(v)}`); } catch (x) { fail(x); } }); };
    setTimeout(() => $('#gaa')?.focus(), 250); // after the scanner's Enter has finished
  }
  if (g.state === 'active') {
    $('#grall').onclick = () => { $('#gra').value = g.balance; $('#gra').focus(); };
    $('#gr').onsubmit = (e) => { e.preventDefault(); const v = Number($('#gra').value); if (!(v > 0)) return $('#gra').focus();
      busy($('#gr .btn'), async () => { try { const r = await api.giftRedeem(g.code, v); after(r, `${money(v)} karttan düşüldü · kalan ${money(r.balance)}`); } catch (x) { fail(x); } }); };
    setTimeout(() => $('#gra')?.focus(), 250);
  }
}
function holderRow(g) {
  return `<div class="row" id="gh" style="margin:-2px 0 14px;flex-wrap:nowrap"><span class="note">Kime verildi:</span>
    <b class="grow" style="font-weight:600">${g.holder_name ? esc(g.holder_name) : '<span class="note">yazılmadı</span>'}</b><button type="button" class="link" id="ghe">${g.holder_name ? 'değiştir' : 'ekle'}</button></div>`;
}
function bindHolder(g, after) {
  const e = $('#ghe'); if (!e) return;
  e.onclick = () => {
    $('#gh').innerHTML = `<input id="ghi" maxlength="80" value="${esc(g.holder_name || '')}" placeholder="Ad soyad" aria-label="Kime verildi" style="min-height:40px"><button type="button" class="btn sm" id="ghs">Kaydet</button>`;
    $('#ghi').focus();
    const save = () => busy($('#ghs'), async () => { try { after(await api.giftSetHolder(g.code, $('#ghi').value), 'İsim kaydedildi'); } catch (x) { fail(x); } });
    $('#ghs').onclick = save; $('#ghi').onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } };
  };
}
const GIFT_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="8" width="17" height="12" rx="1.5"/><path d="M2.5 8h19v3.5h-19zM12 8v12M12 8c-1.6-3.2-5.5-3.4-5.5-1 0 1.4 2.7 1 5.5 1zm0 0c1.6-3.2 5.5-3.4 5.5-1 0 1.4-2.7 1-5.5 1z"/></svg>';
