// ELIO ROOM Club — reception panel
import { connect } from './lib/api.js';
import { $, $$, esc, money, day, dateTime, prettyPhone, toast, busy } from './lib/util.js';
import { errorText } from './lib/errors.js';
import { requireStaff, staffHeader, bindLogout } from './lib/staff-auth.js';

const api = connect('staff');
const root = $('#app');
const fail = (e) => toast(errorText(e), { kind: 'error' });
let current = null, results = [], searchSeq = 0, gift = null, packMode = false;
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
      <p style="margin:8px 2px 0"><a class="link" href="/paket/">Davet paketlerini hızlı bağla →</a></p>
      <div class="results" id="res"></div>
      <video id="vid" playsinline muted hidden style="width:100%;border-radius:16px;margin-top:12px"></video>
      <div class="card" style="margin-top:18px"><h3>Yeni müşteri</h3>
        <form id="nc" class="stack" novalidate>
          <div><label for="nn">Ad soyad</label><input id="nn" autocomplete="off"></div>
          <div><label for="np">Telefon</label><input id="np" inputmode="tel" placeholder="05xx xxx xx xx"></div>
          <p class="err-text" id="ne"></p><button class="btn">Üye oluştur</button></form>
        <p class="note" style="margin:10px 0 0">Müşteri uygulamada aynı numarayla üye olunca hesabı bu kayda bağlanır; ilk ziyarette burada onaylarsınız.</p></div>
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
  if (navigator.mediaDevices?.getUserMedia) { $('#cam').hidden = false; $('#cam').onclick = () => scanWithCamera(); }
}

async function search(text) {
  const seq = ++searchSeq, box = $('#res');
  if (text.trim().length < 2) { box.innerHTML = ''; results = []; gift = null; return; }
  try {
    const [r, g] = await Promise.all([api.search(text), looksLikeCode(text) ? api.giftLookup(text).catch(() => null) : null]);
    if (seq !== searchSeq) return;
    results = r.results; gift = g;
    box.innerHTML = (g ? `<button data-giftcode="${esc(g.code)}"><span class="dot" style="background:#B8995C"></span><span class="grow"><b>${giftTitle(g)}</b><span class="note"> · ${esc(g.code)}</span></span><span class="pill">${esc(giftStateLabel(g))}</span></button>` : '') + results.map((c) => `<button data-id="${esc(c.id)}" ${current === c.id ? 'aria-current="true"' : ''}><span class="dot tier-${esc(c.tier || 'NONE')}"></span>
      <span class="grow"><b>${esc(c.full_name)}</b><span class="note"> · ${esc(c.member_id)} · …${esc(c.phone_last4)}</span></span><span class="pill">${esc(c.tier_name || 'Üye')}</span></button>`).join('')
      || (g ? '' : !r.card && looksLikeCode(text) && /[A-Za-z]/.test(text) ? `<button data-newgift="${esc(text.trim())}"><span class="dot" style="background:#B8995C"></span><span class="grow"><b>Kayıtlı olmayan kod</b><span class="note"> · yeni hediye kartı olarak sat</span></span></button>` : r.card ? `<div class="card light">Boş kart <b>${esc(r.card.code)}</b>${r.card.status === 'revoked' ? ' (iptal)' : ''}. Bağlamak için müşteriyi açıp "Kart bağla"ya basın.</div>`
                 : '<p class="note">Bulunamadı. Yeni müşteri olarak ekleyebilirsiniz.</p>');
  } catch (e) { fail(e); }
}

function openBest(text) {
  packMode = false;
  if (gift && !results.length) return renderGift(gift);
  // the QR shown in the customer's own app: scanning it at the desk also confirms their app account
  if (results.length === 1) return openCustomer(results[0].id, { fromAppQr: /^\s*ERQ-/i.test(text) });
  if (!results.length && $('#res [data-newgift]')) renderGift({ code: text.trim(), state: 'new' });
}

async function openCustomer(id, opts = {}) {
  const fresh = current !== id;
  current = id; delete $('#profile').dataset.gift;
  $$('#res [data-id]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === id)));
  const p = $('#profile');
  p.innerHTML = '<div class="skeleton" style="height:320px"></div>';
  try {
    const d = await api.customer(id);
    if (opts.fromAppQr && d.profile.app_linked && !d.profile.app_verified) {
      await api.appVerify(id); d.profile.app_verified = true;
      toast(`${d.profile.full_name} · uygulama hesabı onaylandı. Bu kişi değilse profilde bağlantıyı kaldırın.`);
    }
    renderProfile(d);
  } catch (e) { p.innerHTML = `<p class="err-text">${esc(errorText(e))}</p>`; }
  // on a phone the profile is below the search; bring it into view when a new customer is opened
  if (fresh && innerWidth < 800) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    <div class="benefit">${tier ? `<b>${esc(tier.name_tr)} üye${tier.manual ? ' (elle verildi)' : ''}</b>` : '<b>Henüz seviye yok</b>'}
      <span class="note" style="display:block">Toplam ödeme: <span style="font-weight:800;color:var(--ink)">${money(m.spend)}</span>${m.start ? ` · ilk ödeme ${esc(day(m.start))}` : ' · henüz ödeme yok'}</span>
      <span class="note" style="display:block">${m.state === 'top' ? 'En üst seviyede, tüm hediyeler kazanıldı.' : m.state === 'closed' ? 'Hedef süreleri doldu; toplam korunuyor.' : m.next ? (m.state === 'new' ? 'Henüz ödeme yok · ilk ödemeyle Bronze olur.' : `${m.next.kind === 'gift' ? `${money(m.next.gift_amount)} hediye` : `${esc(m.next.name_tr)} (+${money(m.next.gift_amount)} hediye)`} için ${money(m.next.remaining)} kaldı · son gün ${esc(day(m.next.deadline))} (${m.next.days_left} gün)`) : ''}</span>
      <span class="note" style="display:block">Hediyeler: ${m.tiers.map((r) => `${r.passed ? '✓' : r.missed ? '✗' : '○'} ${money(r.gift_target)} → ${money(r.gift_amount)}`).join(' · ')}</span></div>
    ${appBox(p)}
    ${phonesBox(d)}
    <details class="card light" style="margin:-4px 0 12px;padding:10px 14px" ${m.manual ? 'open' : ''}><summary class="link">${m.manual ? `Elle verilen seviye: <b>${esc((m.tiers.find((t) => t.key === m.manual.key) || {}).name_tr || m.manual.key)}</b>${m.manual.until ? ` · ${esc(day(m.manual.until))} tarihine kadar` : ' · süresiz'}${m.manual.expired ? ' (süresi doldu)' : ''}${m.manual.note ? ` · ${esc(m.manual.note)}` : ''}` : 'Seviyeyi elle ver'}</summary>
      <form id="mt" class="stack" style="margin-top:8px">
        <div class="grid2"><div><label for="mtk">Seviye</label><select id="mtk"><option value="">Yok (harcamaya göre)</option>${m.tiers.map((t) => `<option value="${esc(t.key)}" ${m.manual?.key === t.key ? 'selected' : ''}>${esc(t.name_tr)}</option>`).join('')}</select></div>
          <div><label for="mtu">Son gün <span class="note">(boş = süresiz)</span></label><input id="mtu" type="date" value="${esc(m.manual?.until || '')}"></div></div>
        <div><label for="mtn">Not <span class="note">(ör. Davet 17.12)</span></label><input id="mtn" maxlength="80" value="${esc(m.manual?.note || '')}"></div>
        <button class="btn sm">Kaydet</button>
        <p class="note" style="margin:0">Müşteri, harcamasına göre hak ettiği seviye ile burada verilen seviyeden yüksek olanı görür.</p></form></details>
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
          <button class="btn sm" data-gift="${esc(g.id)}" data-tiergift="${g.kind === 'tier' ? '1' : ''}">Kullandır</button></div>
          ${g.kind === 'tier' ? `<form class="row" data-gform="${esc(g.id)}" hidden style="flex-wrap:nowrap;margin:-4px 0 12px"><input placeholder="Hangi hizmet verildi? (ör. Head SPA)" aria-label="Verilen hizmet" required><button class="btn sm">Onayla</button></form>` : ''}`).join('') || '<p class="note" style="margin:0">Kullanılmamış hediye yok.</p>'}
        ${(d.gift_history || []).length ? `<details style="margin-top:6px"><summary class="link">Geçmiş hediyeler</summary>${d.gift_history.map((g) => `<div class="note" style="padding:3px 0">${esc(g.title_tr)} · ${{ used: 'kullanıldı', expired: 'süresi doldu', cancelled: 'iptal' }[g.state]}${g.at ? ' ' + esc(day(g.at)) : ''}${g.note ? ' · ' + esc(g.note) : ''}</div>`).join('')}</details>` : ''}</div>
    </div>
    <details class="card light" style="margin-top:12px"><summary class="link"><b>Ödemeler ve hizmetler</b> · ${d.visits?.length || 0} kayıt · toplam ${money(m.spend)}</summary>
      ${(d.visits || []).map((v) => `<div class="row note" style="justify-content:space-between;padding:4px 0;flex-wrap:nowrap"><span>${esc(day(v.date))} · ${esc(v.refund ? 'İade' + (v.service ? ' · ' + v.service : '') : (v.service || '—'))}</span><span class="num">${money(v.amount)}</span></div>`).join('') || '<p class="note">Kayıt yok. Ödemeler Dr Clinic dosyasından içe aktarılır.</p>'}</details>
    <div class="card light" style="margin-top:12px"><h3>Randevu</h3><p class="note" style="margin:0">${nextA ? esc(dateTime(nextA.starts_at)) + ' · ' + esc(nextA.service || '') + (nextA.staff ? ' · ' + esc(nextA.staff) : '') : 'Planlanmış randevu yok.'}</p></div>
    <div class="card light" style="margin-top:12px"><h3>Fiziksel kart</h3>
      ${d.cards.map((k) => `<div class="row" style="margin-bottom:8px"><span class="grow num">${esc(k.code)}</span><button class="link" data-revoke="${esc(k.code)}">kaybolduysa iptal et</button></div>`).join('') || '<p class="note">Bağlı kart yok.</p>'}
      <form id="kb" class="row" style="flex-wrap:nowrap"><input id="kbc" placeholder="Yeni kartın kodunu okut" aria-label="Kart kodu" autocomplete="off"><button class="btn ghost sm">Kart bağla</button></form></div>`;

  bindAppBox(p); bindPhonesBox(d);
  $('#mt').onsubmit = (e) => { e.preventDefault();
    busy($('#mt .btn'), async () => { try { await api.setManualTier(p.id, $('#mtk').value || null, $('#mtu').value || null, $('#mtn').value || null); toast('Seviye kaydedildi'); reload(); } catch (x) { fail(x); } }); };
  $('#cu').onsubmit = (e) => { e.preventDefault(); const v = Number($('#cua').value);
    busy($('#cu .btn'), async () => { try { const r = await api.useCredit(p.id, v); toast(`${money(v)} krediden düşüldü · kalan ${money(r.balance)}`, { undo: () => undo(r.entry_id) }); reload(); } catch (x) { fail(x); } }); };
  $('#cl').onsubmit = (e) => { e.preventDefault(); const paid = $('#clp').value === '' ? null : Number($('#clp').value), credit = Number($('#clc').value);
    busy($('#cl .btn'), async () => { try { const r = await api.loadCredit(p.id, credit, paid); toast(`${money(credit)} kredi yüklendi`, { undo: () => undo(r.entry_id) }); reload(); } catch (x) { fail(x); } }); };
  $$('[data-rev]').forEach((b) => (b.onclick = () => undo(b.dataset.rev)));
  $$('#profile [data-open]').forEach((b) => (b.onclick = () => openCustomer(b.dataset.open)));
  $$('[data-gform]').forEach((f) => (f.onsubmit = (e) => { e.preventDefault(); const id = f.dataset.gform, note = $('input', f).value;
    busy($('.btn', f), async () => { try { await api.useGiftService(id, note); toast('Hediye kullanıldı', { undo: async () => { try { await api.undoGift(id); reload(); } catch (x) { fail(x); } } }); reload(); } catch (x) { fail(x); } }); }));
  $$('[data-gift]').forEach((b) => (b.onclick = () => b.dataset.tiergift ? (() => { const f = $(`[data-gform="${b.dataset.gift}"]`); f.hidden = false; $('input', f).focus(); })() : busy(b, async () => {
    try { await api.useGift(b.dataset.gift); toast('Hediye kullanıldı', { undo: async () => { try { await api.undoGift(b.dataset.gift); reload(); } catch (x) { fail(x); } } }); reload(); } catch (x) { fail(x); } })));
  $$('[data-revoke]').forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'emin misiniz? tekrar basın'; return; }
    try { await api.revokeCard(b.dataset.revoke); toast('Kart iptal edildi'); reload(); } catch (x) { fail(x); }
  }));
  $('#kb').onsubmit = (e) => { e.preventDefault();
    busy($('#kb .btn'), async () => { try { const r = await api.assignCard(p.id, $('#kbc').value); toast(`Kart bağlandı: ${r.code}`); reload(); } catch (x) { fail(x); } }); };
}

// App account: e-mail + password. A self-made account sees its history only after reception confirms the person.
function appBox(p) {
  if (!p.app_linked) return `<details class="card light" style="margin:-4px 0 12px;padding:10px 14px"><summary class="link">Uygulama hesabı yok · hesap oluştur</summary>
    <form id="ac" class="row" style="flex-wrap:nowrap;margin-top:8px"><input id="ace" type="email" inputmode="email" autocapitalize="off" placeholder="Müşterinin e-posta adresi" aria-label="E-posta"><button class="btn sm">Hesap oluştur</button></form>
    <p class="note" style="margin:6px 0 0">Sistem geçici bir şifre verir; müşteri ilk girişte kendi şifresini belirler. Hesap onaylı başlar.</p><div id="tp"></div></details>`;
  if (!p.app_verified) return `<div class="alert" style="margin:-4px 0 12px"><b>Uygulama hesabı onay bekliyor</b> · ${esc(p.email || '')}
    <p class="note" style="margin:4px 0 8px">En kolayı: müşterinin uygulamasındaki QR kodu okutun, hesap kendiliğinden onaylanır. Ya da kişinin ${esc(p.full_name)} olduğunu kontrol edip "Onayla"ya basın.</p>
    <div class="row"><button class="btn sm" id="av">Onayla</button><button class="btn ghost sm" id="au">Bu kişi değil · bağlantıyı kaldır</button></div></div>`;
  return `<p class="note" style="margin:-4px 0 12px">Uygulama: ${esc(p.email || '')} · onaylı · <button class="link" id="atp">şifresini unuttu · geçici şifre ver</button> · <button class="link" id="au">bu kişi değil · bağlantıyı kaldır</button></p><div id="tp"></div>`;
}
// Extra numbers and merging two records of the same person
function phonesBox(d) {
  const p = d.profile, extra = d.phones || [], lonely = p.app_linked && !(d.visits || []).length && !d.last_visit;
  return `<details class="card light" style="margin:-4px 0 12px;padding:10px 14px" ${lonely ? 'open' : ''}><summary class="link">Telefonlar${extra.length ? ` (${extra.length + 1})` : ''} · kayıt birleştir</summary>
    <div class="note" style="margin-top:8px">Ana numara: <b>${esc(prettyPhone(p.phone))}</b>${extra.map((ph) => `<br>Ek numara: <b>${esc(prettyPhone(ph))}</b> <button class="link" data-rmph="${esc(ph)}">kaldır</button>`).join('')}</div>
    <form id="pa" class="row" style="flex-wrap:nowrap;margin-top:8px"><input id="pan" inputmode="tel" placeholder="Ek numara ekle: 05xx xxx xx xx" aria-label="Ek numara"><button class="btn ghost sm">Ekle</button></form>
    <p class="note" style="margin:6px 0 0">Dr Clinic ödemeleri ve uygulama kaydı, ana veya ek numaralardan biriyle bu kişiye bağlanır.</p>
    <div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
      ${lonely ? '<p class="note" style="margin:0 0 6px"><b>Bu kayıt boş.</b> Müşteri uygulamaya farklı bir numarayla üye olduysa salondaki eski kaydını bulup birleştirin.</p>' : ''}
      <label for="mq">Bu kaydı başka bir kayıtla birleştir</label>
      <input id="mq" placeholder="Eski kaydı ara: isim veya telefon" autocomplete="off"><div id="mres" class="results" style="margin-top:6px"></div>
      <p class="note" style="margin:6px 0 0">Bu kayıttaki her şey (uygulama hesabı, ödemeler, hediyeler, numara) seçtiğiniz kayda taşınır, bu kayıt silinir.</p></div></details>`;
}
function bindPhonesBox(d) {
  const p = d.profile;
  $('#pa').onsubmit = (e) => { e.preventDefault(); busy($('#pa .btn'), async () => { try { await api.phoneAdd(p.id, $('#pan').value); toast('Numara eklendi'); reload(); } catch (x) { fail(x); } }); };
  $$('[data-rmph]').forEach((b) => (b.onclick = () => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'emin misiniz?'; return; }
    busy(b, async () => { try { await api.phoneRemove(p.id, b.dataset.rmph); toast('Numara kaldırıldı'); reload(); } catch (x) { fail(x); } });
  }));
  let t, seq = 0;
  $('#mq').oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const q = $('#mq').value.trim(), my = ++seq, box = $('#mres');
    if (q.length < 2) { box.innerHTML = ''; return; }
    try {
      const r = await api.search(q); if (my !== seq) return;
      const list = r.results.filter((c) => c.id !== p.id);
      box.innerHTML = list.map((c) => `<button type="button" data-into="${esc(c.id)}" data-nm="${esc(c.full_name)}"><span class="dot tier-${esc(c.tier || 'NONE')}"></span><span class="grow"><b>${esc(c.full_name)}</b><span class="note"> · ${esc(c.member_id)} · …${esc(c.phone_last4)}</span></span><span class="pill">birleştir</span></button>`).join('') || '<p class="note">Bulunamadı.</p>';
      $$('[data-into]', box).forEach((b) => (b.onclick = () => {
        if (!b.dataset.sure) { b.dataset.sure = '1'; $('.pill', b).textContent = `${p.full_name} → ${b.dataset.nm} · emin misiniz? tekrar basın`; return; }
        busy(b, async () => { try { const r2 = await api.merge(p.id, b.dataset.into); toast('Kayıtlar birleştirildi'); current = null; openCustomer(r2.id); } catch (x) { fail(x); } });
      }));
    } catch (x) { fail(x); }
  }, 250); };
}

const tempPwBox = (r) => `<div class="alert" style="margin:8px 0 12px"><b>Geçici şifre: <span class="num" style="font-size:20px;letter-spacing:.08em;user-select:all">${esc(r.password)}</span></b>
  <p class="note" style="margin:4px 0 0">${r.email ? esc(r.email) + ' · ' : ''}Müşteriye söyleyin; bu ekrandan çıkınca bir daha gösterilmez. İlk girişte kendi şifresini belirleyecek.</p></div>`;
function bindAppBox(p) {
  const ac = $('#ac');
  if (ac) ac.onsubmit = (e) => { e.preventDefault(); busy($('#ac .btn'), async () => {
    try { const r = await api.appCreate(p.id, $('#ace').value); toast('Uygulama hesabı oluşturuldu'); await reload(); const tp = $('#tp'); if (tp) tp.innerHTML = tempPwBox(r); } catch (x) { fail(x); } }); };
  const av = $('#av');
  if (av) av.onclick = () => busy(av, async () => { try { await api.appVerify(p.id); toast('Hesap onaylandı'); reload(); } catch (x) { fail(x); } });
  const au = $('#au');
  if (au) au.onclick = () => {
    if (!au.dataset.sure) { au.dataset.sure = '1'; au.textContent = 'emin misiniz? tekrar basın'; return; }
    busy(au, async () => { try { await api.appUnlink(p.id); toast('Bağlantı kaldırıldı'); reload(); } catch (x) { fail(x); } });
  };
  const atp = $('#atp');
  if (atp) atp.onclick = () => busy(atp, async () => { try { const r = await api.appTempPassword(p.id); $('#tp').innerHTML = tempPwBox(r); } catch (x) { fail(x); } });
}

async function undo(entryId) {
  try { const r = await api.reverseCredit(entryId); toast(`Geri alındı · bakiye ${money(r.balance)}`); reload(); } catch (x) { fail(x); }
}

async function createCustomer(e) {
  e.preventDefault();
  busy($('#nc .btn'), async () => {
    try {
      const r = await api.createCustomer($('#nn').value, $('#np').value, null);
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

async function scanWithCamera(onCode) {
  const vid = $('#vid');
  try {
    const [stream, read] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }), qrReader()]);
    vid.srcObject = stream; vid.hidden = false; await vid.play();
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); vid.hidden = true; $('#q').focus(); };
    const loop = async () => {
      if (vid.hidden) return;
      const text = await read(vid).catch(() => null);
      if (text) { stop(); if (typeof onCode === 'function') return onCode(text); $('#q').value = text; await search(text); openBest(text); return; }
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
  const title = giftTitle(g);
  const head = `<div class="row"><span class="ico-badge" style="width:46px;height:46px">${GIFT_ICON}</span>
    <div class="grow"><div class="big">${title}</div><div class="note num">${esc(g.code)}</div></div>
    <span class="pill gift-${esc(g.state)}" style="font-size:14px">${esc(giftStateLabel(g))}</span></div>`;
  let body = '';
  if (g.state === 'inactive' || g.state === 'new') body = `<div class="benefit"><b>${g.state === 'new' ? 'Bu kart ilk kez okutuldu.' : 'Bu kart henüz satılmadı.'}</b><span class="note">${g.state === 'new' ? 'Etkinleştirince sisteme kaydedilir. ' : ''}Satışı önce Dr Clinic'te "Hediye Kartı Satışı" olarak kaydedin, sonra tutarı yazıp etkinleştirin.</span></div>
    <form id="ga" class="stack"><label for="gaa">Kart tutarı ₺</label>
      <input id="gaa" type="number" min="1" step="1" inputmode="numeric" placeholder="örn. 2000">
      <div class="row gift-quick">${[1000, 2000, 3000, 5000].map((v) => `<button type="button" class="btn sm ghost" data-q="${v}">${money(v)}</button>`).join('')}</div>
      <label for="gah">Kime verildi <span class="note">(isteğe bağlı)</span></label>
      <input id="gah" maxlength="80" autocomplete="off" placeholder="Ad soyad">
      <button class="btn">Etkinleştir</button></form>
    <button type="button" class="link" id="gpk" style="margin-top:14px">Bu bir davet kartı mı? → Davet paketi oluştur</button>`;
  if ((g.state === 'inactive' || g.state === 'new') && (packMode || /^7\d{3}/.test(g.code))) body = packForm(g);
  else if ((g.state === 'inactive' || g.state === 'new') && /^[56]\d{3}/.test(g.code)) body = `<div class="benefit"><b>Bu bir ${fcol(g.code)} davet kartı (arkadaş kartı).</b><span class="note">Arkadaş kartları tek başına satılmaz. Paketi oluşturmak için önce paketin <strong>yeşil kartını</strong> okutun; krem ve kahverengi kartları orada eklersiniz.</span></div>`;
  else if (g.state === 'inactive' || g.state === 'new') { /* sell form above */ }
  else if (g.state === 'active' && g.kind === 'event_main') body = `<div class="benefit"><span class="note">Şimdi kullanılabilir</span><b style="font-size:30px">${money(g.usable)}</b>
      <span class="note">Kart ${money(g.balance)}${Number(g.locked) > 0 ? ` · <strong>${money(g.locked)} kilitli</strong> (arkadaş kartları kullanılınca açılır)` : ''}${g.expires_at ? ` · son gün ${esc(lastDay(g))}` : ''}</span></div>
    <div class="row" style="margin:-2px 0 10px"><span class="note">Davet sahibi:</span><b>${g.pack?.owner_pending ? `Henüz gelmedi <span class="note">(${esc(g.pack.owner_name)})</span>` : esc(g.holder_name || g.pack?.owner_name || '')}</b></div>
    ${friendsList(g)}
    ${Number(g.usable) > 0 ? `<form id="gr" class="stack">
      <label for="gru">Kartı kullanan kişi (ad soyad)</label><input id="gru" maxlength="80" autocomplete="off" required value="${g.pack?.owner_pending ? '' : esc(g.holder_name || '')}">
      <label for="grp">Telefonu</label><input id="grp" type="tel" inputmode="tel" placeholder="05xx xxx xx xx">
      <label>Kullanılacak tutar</label>
      <div class="row gift-steps">${steps(g).map((v) => `<button type="button" class="btn" data-use="${v}">${money(v)} kullan</button>`).join('')}</div>
      <p class="note" style="margin:0">Yeşil kart 1.000 TL'lik adımlarla kullanılır. Kartı sadece davet sahibi kullanır.${g.pack?.owner_pending ? ' İlk kullanımda yazılan ad ve telefon, paketin sahibi olarak kaydedilir.' : ' Adını kontrol edin.'}</p></form>` : '<div class="alert">Henüz açık tutar yok. Arkadaş kartlarından biri kullanılınca 1.000 TL açılır.</div>'}`;
  else if (g.state === 'active' && g.kind === 'event_friend') body = `<div class="benefit"><span class="note">Kullanılabilir bakiye</span><b style="font-size:30px">${money(g.balance)}</b>
      <span class="note">${g.expires_at ? `Son gün ${esc(lastDay(g))}` : ''}</span></div>
    <div class="card light" style="margin:0 0 12px;padding:12px 14px"><b style="font-size:14px">Bu kartı hediye eden</b>
      <div class="row" style="justify-content:space-between;margin-top:6px;flex-wrap:nowrap"><span>${g.pack?.owner_pending ? `Henüz bilinmiyor <span class="note">(${esc(g.pack.owner_name)})</span>` : esc(g.pack?.owner_name || '—')}</span><span class="note num">yeşil kart ${esc(g.pack?.main || '')}</span></div>
      <div class="note" style="margin-top:4px">${(g.pack?.friends || []).find((f) => f.code === g.code)?.used ? 'Bu kart ilk kullanımda davet sahibinin yeşil kartından 1.000 TL açtı.' : 'Bu kart ilk kez kullanılınca davet sahibinin yeşil kartından 1.000 TL otomatik açılır.'}</div></div>
    <form id="gr" class="stack">
      <label for="gru">Kartı kullanan kişi (ad soyad)</label><input id="gru" maxlength="80" autocomplete="off" required>
      <label for="grp">Telefonu</label><input id="grp" type="tel" inputmode="tel" placeholder="05xx xxx xx xx">
      <button type="button" class="btn" data-use="${Number(g.balance)}">${money(g.balance)} kullan</button>
      <p class="note" style="margin:0">Arkadaş kartı tek seferde, tamamıyla kullanılır. Davet sahibi kendi arkadaş kartını kullanamaz. İlk kullanımda davet sahibinin yeşil kartından 1.000 TL açılır.</form>`;
  else if (g.state === 'active') body = `<div class="benefit"><span class="note">Kullanılabilir bakiye</span><b style="font-size:30px">${money(g.balance)}</b>
      <span class="note">İlk tutar ${money(g.initial_amount)}${g.expires_at ? ` · son gün ${esc(day(g.expires_at))}` : ''}</span></div>
    ${holderRow(g)}
    <form id="gr" class="stack"><label for="gra">Harcanacak tutar ₺</label>
      <div class="row" style="flex-wrap:nowrap"><input id="gra" type="number" min="1" step="0.01" inputmode="decimal" placeholder="Hizmet tutarı"><button class="btn">Karttan düş</button></div>
      <button type="button" class="link" id="grall" style="justify-self:start">Bakiyenin tamamını kullan (${money(g.balance)})</button>
      <p class="note" style="margin:0">Dr Clinic'te ödeme türünü "Hediye Kartı" seçin. Hizmet bakiyeden pahalıysa farkı müşteri öder.</p></form>`;
  else body = (g.kind === 'gift' ? holderRow(g) : g.kind === 'event_main' ? friendsList(g) : '') + `<div class="alert">${g.state === 'empty' ? 'Kartın bakiyesi bitti; tekrar kullanılamaz.' : g.state === 'expired' ? `Kartın süresi doldu (son gün ${esc(lastDay(g))}).` : 'Bu kart iptal edilmiş.'}</div>`;
  const hist = (g.history || []).map((t) => `<div class="row note" style="justify-content:space-between;padding:5px 0;flex-wrap:nowrap">
      <span>${esc(dateTime(t.at))} · ${kind[t.kind] || t.kind}${t.user_name ? ' · ' + esc(t.user_name) : ''}${t.staff ? ' · ' + esc(t.staff) : ''}${t.reversed ? ' · <i>geri alındı</i>' : ''}</span>
      <span class="num">${t.amount > 0 ? '+' : ''}${money(t.amount)}</span></div>`).join('');
  box.innerHTML = head + body + (hist ? `<div class="card light" style="margin-top:14px"><h3>Hareketler</h3>${hist}<p class="note" style="margin:8px 0 0">Yanlış bir işlem olursa yönetici geri alabilir.</p></div>` : '');
  const after = (r, msg) => { toast(msg); gift = r; renderGift(r); const q = $('#q'); q.value = ''; q.focus(); };
  if (g.kind === 'gift') bindHolder(g, after);
  if ($('#gpk')) $('#gpk').onclick = () => { packMode = true; renderGift(g); };
  if ($('#gp')) return bindPackForm(g, after);
  if (g.state === 'inactive' || g.state === 'new') {
    $$('[data-q]').forEach((b) => (b.onclick = () => { $('#gaa').value = b.dataset.q; $('#gaa').focus(); }));
    $('#ga').onsubmit = (e) => { e.preventDefault(); const v = Number($('#gaa').value); if (!(v > 0)) return $('#gaa').focus();
      busy($('#ga > .btn'), async () => { try { after(await api.giftSell(g.code, v, $('#gah').value, g.state === 'new'), `Kart etkinleştirildi · ${money(v)}`); } catch (x) { fail(x); } }); };
    setTimeout(() => $('#gaa')?.focus(), 250); // after the scanner's Enter has finished
  }
  if (g.state === 'active' && g.kind !== 'gift' && $('#gr')) {
    $('#gr').onsubmit = (e) => e.preventDefault();
    $$('#gr [data-use]').forEach((btn) => (btn.onclick = () => {
      const v = Number(btn.dataset.use), user = $('#gru')?.value.trim(), phone = $('#grp')?.value.trim();
      if (!user || user.length < 2) return $('#gru').focus();
      busy(btn, async () => { try { const r = await api.giftUse(g.code, v, user, phone); after(r, `${money(v)} karttan düşüldü`); } catch (x) { fail(x); } });
    }));
    setTimeout(() => $('#gru')?.focus(), 250);
  }
  if (g.state === 'active' && g.kind === 'gift' && $('#gr')) {
    const max = g.kind === 'event_main' ? Number(g.usable) : Number(g.balance);
    $('#grall').onclick = () => { $('#gra').value = max; $('#gra').focus(); };
    $('#gr').onsubmit = (e) => { e.preventDefault(); const v = Number($('#gra').value); if (!(v > 0)) return $('#gra').focus();
      const user = $('#gru')?.value.trim(), phone = $('#grp')?.value.trim();
      if (g.kind === 'event_friend' && (!user || user.length < 2)) return $('#gru').focus();
      busy($('#gr > .row .btn'), async () => { try { const r = await api.giftUse(g.code, v, user, phone); after(r, `${money(v)} karttan düşüldü · kalan ${money(r.balance)}`); } catch (x) { fail(x); } }); };
    setTimeout(() => (g.kind === 'event_friend' ? $('#gru') : $('#gra'))?.focus(), 250);
  }
}
// ----------------------------------------------------------------- event packs (davet paketi)
const steps = (g) => { const u = Number(g.usable), s = Number(g.pack?.unlock_each || 1000), out = []; for (let v = s; v <= u + 0.001; v += s) out.push(v); return out; };
const lastDay = (g) => day(new Date(new Date(g.expires_at).getTime() - 1).toISOString());
const fcol = (code) => (/^6\d{3}/.test(code) ? 'kahverengi' : /^5\d{3}/.test(code) ? 'krem' : 'arkadaş');
const giftTitle = (g) => (g.kind === 'event_main' ? 'Davet kartı · yeşil' : g.kind === 'event_friend' ? `Davet kartı · ${fcol(g.code)}` : /^7\d{3}/.test(g.code) ? 'Davet kartı · yeşil' : /^[56]\d{3}/.test(g.code) ? `Davet kartı · ${fcol(g.code)}` : 'Hediye kartı');
function friendsList(g) {
  const f = g.pack?.friends || [];
  return `<div class="card light" style="margin:0 0 12px;padding:12px 14px"><b style="font-size:14px">Arkadaş kartları</b>${f.map((x) => `<div class="row note" style="justify-content:space-between;margin-top:6px;flex-wrap:nowrap">
    <span class="num">${esc(x.code)}</span><span>${x.used ? `✓ kullanıldı${x.used_by ? ' · ' + esc(x.used_by) : ''}` : 'bekleniyor'}</span></div>`).join('')}</div>`;
}
const PACK_KEY = 'elio-pack-defaults';
function packDefaults() { try { return JSON.parse(localStorage.getItem(PACK_KEY)) || {}; } catch { return {}; } }
function packForm(g) {
  const d = packDefaults();
  return `<div class="benefit"><b>Davet paketi oluştur</b><span class="note">Bu kart <strong>yeşil kart</strong> (davet sahibinin) olur. Aynı pakete girecek <strong>krem</strong> ve <strong>kahverengi</strong> kartları okutun, davet sahibinin adını yazın.</span></div>
  <form id="gp" class="stack">
    <label>Yeşil kart (sahibi)</label><input value="${esc(g.code)}" disabled class="num">
    ${[1, 2].map((i) => `<label for="gpf${i}">${i === 1 ? 'Krem kart' : 'Kahverengi kart'}</label><div class="row" style="flex-wrap:nowrap"><input id="gpf${i}" class="num" autocomplete="off" placeholder="Kartı okutun veya kodu yazın"><button type="button" class="btn ghost sm" data-camf="gpf${i}" title="Kamera ile okut">Kamera</button></div>`).join('')}
    <label for="gpn">Davet sahibinin adı soyadı</label><input id="gpn" maxlength="80" autocomplete="off" required>
    <label for="gpt">Telefonu <span class="note">(önerilir: kendi arkadaş kartını kullanmasını engeller)</span></label><input id="gpt" type="tel" inputmode="tel" placeholder="05xx xxx xx xx">
    <div class="grid2"><div><label for="gpe">Etkinlik adı</label><input id="gpe" value="${esc(d.event || '')}" placeholder="örn. Aralık daveti"></div>
      <div><label for="gpd">Son kullanım günü</label><input id="gpd" type="date" value="${esc(d.lastDay || '')}"></div></div>
    <details><summary class="link">Tutarlar (yeşil ${money(d.main || 2000)} · arkadaş ${money(d.friend || 1000)})</summary>
      <div class="grid2" style="margin-top:8px"><div><label for="gpm">Yeşil kart ₺</label><input id="gpm" type="number" min="1" value="${d.main || 2000}"></div>
      <div><label for="gpr">Arkadaş kartı ₺ (her biri)</label><input id="gpr" type="number" min="1" value="${d.friend || 1000}"></div></div></details>
    <button class="btn">Paketi oluştur</button>
    <button type="button" class="link" id="gpx" style="justify-self:start">Vazgeç, normal hediye kartı olarak sat</button>
  </form>`;
}
function bindPackForm(g, after) {
  $('#gpx').onclick = () => { packMode = false; renderGift(g); };
  if (/^7\d{3}/.test(g.code)) $('#gpx').hidden = true;
  $$('[data-camf]').forEach((b) => (b.onclick = () => scanWithCamera((text) => { const el = $('#' + b.dataset.camf); el.value = text; el.dispatchEvent(new Event('change')); (el.id === 'gpf1' ? $('#gpf2') : $('#gpn')).focus(); })));
  // a USB scanner types the code and presses Enter: move to the next field instead of submitting
  ['gpf1', 'gpf2'].forEach((id, i) => $('#' + id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $(i ? '#gpn' : '#gpf2').focus(); } }));
  $('#gp').onsubmit = (e) => {
    e.preventDefault();
    const o = { main: g.code, friends: [$('#gpf1').value.trim(), $('#gpf2').value.trim()], name: $('#gpn').value.trim(), phone: $('#gpt').value.trim(),
      event: $('#gpe').value.trim(), lastDay: $('#gpd').value || null, mainAmount: Number($('#gpm').value) || 2000, friendAmount: Number($('#gpr').value) || 1000 };
    if (!o.friends[0]) return $('#gpf1').focus();
    if (!o.friends[1]) return $('#gpf2').focus();
    if (o.name.length < 2) return $('#gpn').focus();
    try { localStorage.setItem(PACK_KEY, JSON.stringify({ event: o.event, lastDay: o.lastDay, main: o.mainAmount, friend: o.friendAmount })); } catch { /* private mode */ }
    busy($('#gp > .btn'), async () => { try { const r = await api.giftPackCreate(o); packMode = false; after(r, `Paket oluşturuldu · ${o.name}`); } catch (x) { fail(x); } });
  };
  setTimeout(() => $('#gpf1')?.focus(), 250);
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
