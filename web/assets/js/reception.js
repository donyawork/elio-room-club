// ELIO ROOM Club — reception panel
import { connect } from './lib/api.js';
import { $, $$, esc, money, day, dateTime, prettyPhone, toast, busy } from './lib/util.js';
import { errorText } from './lib/errors.js';
import { requireStaff, staffHeader, bindLogout } from './lib/staff-auth.js';

const api = connect('staff');
const root = $('#app');
const fail = (e) => toast(errorText(e), { kind: 'error' });
let current = null, results = [], searchSeq = 0;

const me = await requireStaff(api, root, { title: 'Resepsiyon girişi' });
render();

function render() {
  root.innerHTML = `${staffHeader(me, api, 'Resepsiyon')}
  <div class="wrap"><div class="cols">
    <div>
      <div class="row" style="flex-wrap:nowrap"><input class="search grow" id="q" placeholder="QR okut veya telefon, isim, üye no yaz" autocomplete="off" aria-label="Müşteri ara">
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
    if (results.length === 1) openCustomer(results[0].id);
  });
  $('#res').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) openCustomer(b.dataset.id); });
  $('#nc').onsubmit = createCustomer;
  if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) { $('#cam').hidden = false; $('#cam').onclick = scanWithCamera; }
}

async function search(text) {
  const seq = ++searchSeq, box = $('#res');
  if (text.trim().length < 2) { box.innerHTML = ''; results = []; return; }
  try {
    const r = await api.search(text);
    if (seq !== searchSeq) return;
    results = r.results;
    box.innerHTML = results.map((c) => `<button data-id="${esc(c.id)}" ${current === c.id ? 'aria-current="true"' : ''}><span class="dot tier-${esc(c.tier || 'NONE')}"></span>
      <span class="grow"><b>${esc(c.full_name)}</b><span class="note"> · ${esc(c.member_id)} · …${esc(c.phone_last4)}</span></span><span class="pill">${esc(c.tier_name || 'Üye')}</span></button>`).join('')
      || (r.card ? `<div class="card light">Boş kart <b>${esc(r.card.code)}</b>${r.card.status === 'revoked' ? ' (iptal)' : ''}. Bağlamak için müşteriyi açıp "Kart bağla"ya basın.</div>`
                 : '<p class="note">Bulunamadı. Yeni müşteri olarak ekleyebilirsiniz.</p>');
  } catch (e) { fail(e); }
}

async function openCustomer(id) {
  current = id;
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

async function scanWithCamera() {
  const vid = $('#vid');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    vid.srcObject = stream; vid.hidden = false; await vid.play();
    const det = new BarcodeDetector({ formats: ['qr_code'] });
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); vid.hidden = true; };
    const loop = async () => {
      if (vid.hidden) return;
      const codes = await det.detect(vid).catch(() => []);
      if (codes[0]?.rawValue) { stop(); $('#q').value = codes[0].rawValue; await search(codes[0].rawValue); if (results.length === 1) openCustomer(results[0].id); return; }
      requestAnimationFrame(loop);
    };
    vid.onclick = stop; loop();
  } catch (x) { toast('Kamera açılamadı', { kind: 'error' }); }
}
