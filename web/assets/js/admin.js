// ELIO ROOM Club — admin panel
import { icon, ICONS } from './lib/icons.js';
import { connect } from './lib/api.js';
import { $, $$, esc, money, day, dateTime, prettyPhone, toast, busy, qrSvg } from './lib/util.js';
import { errorText } from './lib/errors.js';
import { requireStaff, staffHeader, bindLogout } from './lib/staff-auth.js';
import { KINDS, readFile, readText, mapColumns, toRows } from './lib/importer.js';

const api = connect('staff');
const root = $('#app');
const fail = (e) => toast(errorText(e), { kind: 'error' });
const TIER_NAME = { NONE: 'Üye', BRONZE: 'Bronze', SILVER: 'Silver', GOLD: 'Gold' };

const me = await requireStaff(api, root, { title: 'Yönetim girişi', minRole: 'admin' });

const PAGES = [
  ['ozet', 'Özet', pageDashboard], ['raporlar', 'Raporlar', pageReports], ['iceaktar', 'Dr Clinic içe aktar', pageImport], ['musteriler', 'Müşteriler', pageCustomers],
  ['hizmetler', 'Hizmetler', pageServices], ['kurallar', 'Kurallar', pageRules], ['kartlar', 'Kartlar', pageCards], ['hediye', 'Hediye kartları', pageGiftCards], ['personel', 'Personel', pageStaff],
];
root.innerHTML = `${staffHeader(me, api, 'Yönetim')}<div class="wrap"><nav class="navtabs" id="nav">${PAGES.map(([k, l]) => `<a href="#${k}" data-k="${k}">${l}</a>`).join('')}</nav><section id="page"></section></div>`;
bindLogout(api);
const page = $('#page');

function route() {
  const k = location.hash.slice(1) || 'ozet', p = PAGES.find((x) => x[0] === k) || PAGES[0];
  $$('#nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.k === p[0] ? 'page' : 'false'));
  page.onclick = null;
  page.innerHTML = '<div class="skeleton" style="height:260px"></div>';
  p[2]().catch((e) => { page.innerHTML = `<p class="err-text">${esc(errorText(e))}</p>`; });
}
addEventListener('hashchange', route);
route();

// ----------------------------------------------------------------- dashboard
async function pageDashboard() {
  const d = await api.dashboard();
  const max = Math.max(1, ...d.distribution.map((x) => x.count));
  page.innerHTML = `<h1>Kulüp özeti</h1><p class="note" style="margin:0 0 18px">Seviyeler, her müşterinin ilk ödemesinden itibaren Dr Clinic ödemelerine göre otomatik hesaplanır.</p>
    <div class="kpis">${[['Üye', d.members], ['Uygulamayı kullanan', d.app_users], ['Seviyeli üye', d.with_tier], ['Kullanılmamış kredi', money(d.credit_outstanding)]]
      .map(([k, v]) => `<div class="card kpi"><span class="note">${k}</span><b>${v}</b></div>`).join('')}</div>
    <div class="grid2">
      <div class="card"><h2>Seviye dağılımı</h2><div class="bars">${d.distribution.map((x) => `<div class="barrow"><span>${TIER_NAME[x.key] || x.key}</span>
        <span class="b dot tier-${x.key}" style="width:${(x.count / max) * 100}%;border-radius:6px"></span><span class="num" style="text-align:end">${x.count}</span></div>`).join('')}</div>
        <p class="note">Toplam üye harcaması: <b>${money(d.spend_window)}</b>${d.unmatched_payments ? ` · Üye olmayan numaralardan ${d.unmatched_payments} ödeme bekliyor (o kişi üye olunca otomatik bağlanır).` : ''}</p></div>
      <div class="card"><h2>Seviye atlamaya yakın</h2>${listPeople(d.near_upgrade, (x) => `${esc(x.next)} için ${money(x.remaining)}`)}
        <h2 style="margin-top:18px">Uzun süredir gelmeyen</h2>${listPeople(d.idle, (x) => `son ziyaret ${esc(day(x.last_visit))}`)}
        <h2 style="margin-top:18px">Yaklaşan doğum günleri</h2>${listPeople(d.birthdays || [], (x) => esc(day(x.date, 'tr', { day: 'numeric', month: 'long' })))}</div>
    </div>`;
}
const listPeople = (arr, sub) => arr.length ? `<div class="list">${arr.map((x) => `<a class="li" style="text-decoration:none;color:inherit" href="#musteriler" data-open="${esc(x.id)}"><span class="grow"><b>${esc(x.full_name)}</b></span><span class="note">${sub(x)}</span></a>`).join('')}</div>` : '<p class="note">Yok.</p>';
document.addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (a) sessionStorage.setItem('elio-open', a.dataset.open); });

// ----------------------------------------------------------------- reports
const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const monthLabel = (iso) => { const [y, m] = iso.split('-'); return `${MONTHS_TR[Number(m) - 1]} ${y.slice(2)}`; };
const compact = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} Mn` : n >= 1e3 ? `${Math.round(n / 1e3)} B` : String(Math.round(n));

// Hand-drawn SVG column chart: one series, labels under each bar, value on hover/title
function columns(data, { value, fmt = (v) => v, height = 180, tone = 'acc' }) {
  const max = Math.max(1, ...data.map(value)), w = 100 / data.length;
  return `<svg class="chart" viewBox="0 0 100 ${height / 3}" preserveAspectRatio="none" role="img" aria-label="aylık grafik">
    ${data.map((d, i) => { const h = (value(d) / max) * (height / 3 - 2); return `<rect x="${i * w + w * 0.18}" y="${height / 3 - h}" width="${w * 0.64}" height="${Math.max(h, value(d) ? 0.6 : 0)}" rx="0.6" class="bar-${tone}"><title>${esc(monthLabel(d.month))}: ${esc(fmt(value(d)))}</title></rect>`; }).join('')}
  </svg><div class="chart-x" style="grid-template-columns:repeat(${data.length},1fr)">${data.map((d) => `<span>${esc(monthLabel(d.month).split(' ')[0])}</span>`).join('')}</div>`;
}

async function pageReports() {
  const months = Number(sessionStorage.getItem('elio-rep-months') || 12);
  const r = await api.reports(months);
  const mo = r.monthly, sum = (k) => mo.reduce((a, x) => a + Number(x[k] || 0), 0);
  const revenue = sum('revenue'), visits = sum('visits'), avg = visits ? revenue / visits : 0;
  const m = r.members, pct = (a, b) => b ? `%${Math.round((a / b) * 100)}` : '—';
  const tierTotal = r.tiers.reduce((a, t) => a + Number(t.spend), 0);
  const GIFT = { birthday: 'Doğum günü', referral: 'Arkadaş daveti', tier: 'Seviye', campaign: 'Kampanya', manual: 'Genel' };
  page.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end"><div><h1>Raporlar</h1>
      <p class="note" style="margin:0">${esc(day(r.from))} – bugün · Dr Clinic'ten içe aktarılan ödemelere göre</p></div>
      <div class="row"><div class="seg" id="per">${[3, 6, 12, 24].map((n) => `<button data-m="${n}" aria-pressed="${n === months}">${n} ay</button>`).join('')}</div>
      <button class="btn ghost sm" id="csv">CSV indir</button></div></div>
    <div class="kpis" style="margin-top:16px">${[['Ciro', money(revenue)], ['Ziyaret', visits], ['Ortalama işlem', money(avg)], ['Yeni üye', sum('new_members')], ['Uygulamaya katılan', sum('app_joins')], ['Kullanılmamış kredi', money(r.credit.outstanding)]]
      .map(([k, v]) => `<div class="card kpi"><span class="note">${k}</span><b>${v}</b></div>`).join('')}</div>
    <div class="grid2">
      <div class="card"><h2>Aylık ciro</h2>${columns(mo, { value: (x) => Number(x.revenue), fmt: money })}
        <p class="note">En yüksek ay: ${(() => { const b = [...mo].sort((a, c) => c.revenue - a.revenue)[0]; return b && b.revenue ? `${esc(monthLabel(b.month))} · ${money(b.revenue)}` : '—'; })()}</p></div>
      <div class="card"><h2>Aylık yeni üye</h2>${columns(mo, { value: (x) => Number(x.new_members), tone: 'ink' })}
        <p class="note">Aynı dönemde ${sum('app_joins')} kişi uygulamaya giriş yaptı.</p></div>
    </div>
    <div class="grid2" style="margin-top:16px">
      <div class="card"><h2>Üye sağlığı</h2><table><tbody>
        ${[['Toplam üye', m.total, ''], ['Uygulamayı kullanan', m.with_app, pct(m.with_app, m.total)], ['Kampanya SMS izni veren', m.marketing_ok, pct(m.marketing_ok, m.total)],
           ['Son 90 günde gelen', m.active_90, pct(m.active_90, m.total)], ['En az 2 kez gelen', m.repeat, pct(m.repeat, m.total)],
           ['Uzun süredir gelmeyen', m.idle, pct(m.idle, m.total)], ['Hiç ödeme kaydı olmayan', m.never_visited, pct(m.never_visited, m.total)]]
          .map(([k, v, p]) => `<tr><td>${k}</td><td class="r num">${v}</td><td class="r note">${p}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h2>Seviyeler</h2><table><thead><tr><th>Seviye</th><th class="r">Üye</th><th class="r">Harcama (dönem)</th><th class="r">Pay</th></tr></thead><tbody>
        ${r.tiers.map((t) => `<tr><td><span class="dot tier-${esc(t.key)}"></span> ${esc(t.name)}</td><td class="r num">${t.count}</td><td class="r num">${money(t.spend)}</td><td class="r note">${pct(Number(t.spend), tierTotal)}</td></tr>`).join('')}</tbody></table>
        <p class="note">Seviye, son ${esc(r.months)} aya değil kurallardaki hesap dönemine göre hesaplanır.</p></div>
    </div>
    <div class="grid2" style="margin-top:16px">
      <div class="card"><h2>En çok ciro yapan hizmetler</h2>${r.top_services.length ? `<table><thead><tr><th>Hizmet</th><th class="r">Adet</th><th class="r">Ciro</th></tr></thead><tbody>
        ${r.top_services.map((x) => `<tr><td>${esc(x.service)}</td><td class="r num">${x.count}</td><td class="r num">${money(x.revenue)}</td></tr>`).join('')}</tbody></table>` : '<p class="note">Bu dönemde ödeme kaydı yok.</p>'}</div>
      <div class="card"><h2>Hediyeler</h2>${r.gifts.length ? `<table><thead><tr><th>Tür</th><th class="r">Verilen</th><th class="r">Kullanılan</th><th class="r">Oran</th></tr></thead><tbody>
        ${r.gifts.map((g) => `<tr><td>${GIFT[g.kind] || g.kind}</td><td class="r num">${g.issued}</td><td class="r num">${g.used}</td><td class="r note">${pct(g.used, g.issued)}</td></tr>`).join('')}</tbody></table>` : '<p class="note">Bu dönemde hediye verilmedi.</p>'}
        <h2 style="margin-top:18px">Arkadaş daveti</h2>
        <p style="margin:0">${r.referrals.joined} kişi davetle üye oldu · ${r.referrals.rewarded} davet tamamlandı · davetle gelenlerin cirosu <b>${money(r.referrals.revenue)}</b></p>
        ${r.referrals.top.length ? `<p class="note" style="margin:8px 0 0">En çok davet eden: ${r.referrals.top.slice(0, 5).map((x) => `${esc(x.full_name)} (${x.count})`).join(', ')}</p>` : ''}</div>
    </div>
    <div class="card" style="margin-top:16px"><h2>Aylık tablo</h2><div class="scroll"><table><thead><tr><th>Ay</th><th class="r">Ciro</th><th class="r">Ziyaret</th><th class="r">Müşteri</th><th class="r">Yeni üye</th><th class="r">Uygulama</th><th class="r">Kredi satışı</th><th class="r">Kredi kullanımı</th></tr></thead><tbody>
      ${[...mo].reverse().map((x) => `<tr><td>${esc(monthLabel(x.month))}</td><td class="r num">${money(x.revenue)}</td><td class="r num">${x.visits}</td><td class="r num">${x.clients}</td><td class="r num">${x.new_members}</td><td class="r num">${x.app_joins}</td><td class="r num">${money(x.credit_paid)}</td><td class="r num">${money(x.credit_used)}</td></tr>`).join('')}</tbody></table></div></div>`;
  $('#per').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; sessionStorage.setItem('elio-rep-months', b.dataset.m); route(); };
  $('#csv').onclick = () => {
    const head = ['ay', 'ciro', 'ziyaret', 'musteri', 'yeni_uye', 'uygulamaya_katilan', 'kredi_satisi', 'kredi_yuklenen', 'kredi_kullanilan'];
    const lines = mo.map((x) => [x.month, x.revenue, x.visits, x.clients, x.new_members, x.app_joins, x.credit_paid, x.credit_loaded, x.credit_used].join(';'));
    const blob = new Blob(['﻿' + [head.join(';'), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `elio-rapor-${r.from}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

// ----------------------------------------------------------------- import
async function pageImport() {
  const d = await api.dashboard();
  page.innerHTML = `<h1>Dr Clinic içe aktar</h1>
    <p class="note" style="margin:0 0 18px;max-width:70ch">Dr Clinic'ten aldığınız Excel veya CSV dosyasını yükleyin. Sütunlar otomatik tanınır. Aynı satır ikinci kez gelirse atlanır, bu yüzden aynı dosyayı tekrar yüklemek güvenlidir.</p>
    <div class="grid2"><div class="card">
      <label for="kind">Dosya türü</label><select id="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
      <div class="drop" id="drop" style="margin-top:14px"><p style="margin:0 0 10px"><b>Dosyayı buraya bırakın</b> veya</p><input type="file" id="file" accept=".csv,.xlsx,.xls,text/csv" aria-label="Dosya seç"></div>
      <details style="margin-top:12px"><summary class="link">veya metin yapıştır</summary><textarea id="paste" placeholder="tarih;telefon;hizmet;tutar"></textarea><button class="btn ghost sm" id="usepaste" style="margin-top:8px">Önizle</button></details>
    </div><div class="card" id="preview"><p class="note" style="margin:0">Önizleme burada görünecek.</p></div></div>
    <div class="card" style="margin-top:20px"><h2>Son içe aktarmalar</h2>${d.imports.length ? `<div class="scroll"><table><thead><tr><th>Tarih</th><th>Tür</th><th>Dosya</th><th class="r">Satır</th><th class="r">Eklenen</th><th class="r">Tekrar</th><th class="r">Hatalı</th><th></th></tr></thead><tbody>
      ${d.imports.map((i) => `<tr><td>${esc(dateTime(i.created_at))}</td><td>${esc(KINDS[i.kind]?.label || i.kind)}</td><td>${esc(i.filename || '')}</td><td class="r num">${i.totals.rows ?? ''}</td><td class="r num">${i.totals.added ?? ''}</td><td class="r num">${i.totals.duplicates ?? ''}</td><td class="r num">${i.totals.invalid ?? ''}</td>
        <td class="r">${i.undone ? '<span class="note">geri alındı</span>' : i.kind !== 'customers' ? `<button class="link" data-undo="${esc(i.id)}">geri al</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">Henüz içe aktarma yok.</p>'}</div>`;

  let table = null, filename = null;
  const show = (t, name) => { table = t; filename = name; preview(); };
  $('#file').onchange = async (e) => { const f = e.target.files[0]; if (f) try { show(await readFile(f), f.name); } catch (x) { toast('Dosya okunamadı', { kind: 'error' }); } };
  const drop = $('#drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = async (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) show(await readFile(f), f.name); };
  $('#usepaste').onclick = () => show(readText($('#paste').value), 'yapıştırılan metin');
  $('#kind').onchange = () => table && preview();
  $$('[data-undo]').forEach((b) => (b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'emin misiniz?'; return; }
    try { await api.undoImport(b.dataset.undo); toast('İçe aktarma geri alındı'); route(); } catch (x) { fail(x); }
  }));

  function preview() {
    const kind = $('#kind').value, spec = KINDS[kind], m = mapColumns(kind, table), box = $('#preview');
    if (m.missing.length) { box.innerHTML = `<p class="err-text">Bu sütunlar bulunamadı: ${m.missing.join(', ')}. Bulunan başlıklar: ${esc(m.header.join(' | '))}</p>`; return; }
    const rows = toRows(kind, table, m), cols = Object.keys(rows[0] || {});
    box.innerHTML = `<h3>${rows.length} satır · ${esc(filename)}</h3><p class="note">Eşleşen sütunlar: ${Object.entries(m.map).map(([f, i]) => `${f} ← "${esc(m.header[i])}"`).join(', ')}</p>
      <div class="scroll"><table><thead><tr>${cols.map((f) => `<th>${f}</th>`).join('')}</tr></thead><tbody>
      ${rows.slice(0, 8).map((r) => `<tr>${cols.map((f) => `<td>${esc(r[f] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <button class="btn gold" id="go" style="margin-top:12px">${rows.length} satırı içe aktar</button><div id="out" style="margin-top:12px"></div>`;
    $('#go').onclick = () => busy($('#go'), async () => {
      try {
        let tot = { rows: 0, added: 0, duplicates: 0, unmatched: 0, invalid: 0, errors: [], upgraded: [], refs: 0, refunds: 0, gifts: 0 };
        for (let i = 0; i < rows.length; i += 2000) {
          const r = await api.importRows(kind, rows.slice(i, i + 2000), filename);
          for (const k of ['rows', 'added', 'duplicates', 'unmatched', 'invalid']) tot[k] += r[k];
          tot.errors.push(...r.errors.map((e) => ({ ...e, row: e.row + i }))); tot.upgraded.push(...r.upgraded); tot.refs += r.referrals_rewarded || 0; tot.refunds += r.refunds || 0; tot.gifts += r.tier_gifts || 0;
        }
        $('#out').innerHTML = `<div class="card light"><b>${tot.added} eklendi</b> · ${tot.duplicates} tekrar atlandı · ${tot.unmatched} üye olmayan numara · ${tot.invalid} hatalı satır
          ${tot.refunds ? `<p style="margin:8px 0 0">${tot.refunds} iade satırı (eksi tutar) toplamdan düşüldü.</p>` : ''}
          ${tot.gifts ? `<p style="margin:8px 0 0">${tot.gifts} seviye hediyesi verildi; müşteriler uygulamada görür.</p>` : ''}
          ${tot.refs ? `<p style="margin:8px 0 0">${tot.refs} arkadaş daveti tamamlandı; davet eden ve edilen hediyelerini aldı.</p>` : ''}
          ${tot.upgraded.length ? `<p style="margin:8px 0 0">Seviye atlayan: ${tot.upgraded.map((u) => `${esc(u.full_name)} → ${TIER_NAME[u.tier] || u.tier}`).join(', ')}</p>` : ''}
          ${tot.errors.length ? `<p class="note" style="margin:8px 0 0">Hatalı satırlar: ${tot.errors.slice(0, 20).map((e) => `#${e.row + m.headerIdx + 1} (${esc(e.reason)})`).join(', ')}</p>` : ''}</div>`;
        toast('İçe aktarma tamamlandı');
      } catch (x) { fail(x); }
    });
  }
}

// ----------------------------------------------------------------- customers
async function pageCustomers() {
  page.innerHTML = `<h1>Müşteriler</h1><div class="cols"><div><input class="search" id="cq" placeholder="İsim, telefon veya üye no" aria-label="Müşteri ara"><div id="clist" style="margin-top:12px"></div></div>
    <div class="card" id="cdet"><p class="note" style="margin:0">Detay için bir müşteri seçin.</p></div></div>`;
  let timer, offset = 0;
  const load = async (q, off = 0) => {
    offset = off;
    const r = await api.customers(q, 50, off);
    $('#clist').innerHTML = `<p class="note">${r.total} müşteri</p><div class="results">${r.rows.map((c) => `<button data-id="${esc(c.id)}"><span class="dot tier-${esc(c.tier || 'NONE')}"></span>
      <span class="grow"><b>${esc(c.full_name)}</b><span class="note"> · ${esc(c.member_id)} · ${esc(prettyPhone(c.phone))}</span></span><span class="note">${c.has_app ? 'uygulamada' : ''}</span></button>`).join('')}</div>
      <div class="row" style="margin-top:10px">${off > 0 ? '<button class="btn ghost sm" id="prev">Önceki</button>' : ''}${off + 50 < r.total ? '<button class="btn ghost sm" id="next">Sonraki</button>' : ''}</div>`;
    $('#prev') && ($('#prev').onclick = () => load(q, off - 50));
    $('#next') && ($('#next').onclick = () => load(q, off + 50));
  };
  $('#cq').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => load(e.target.value).catch(fail), 250); };
  $('#clist').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) detail(b.dataset.id); };
  await load('');
  const pre = sessionStorage.getItem('elio-open'); if (pre) { sessionStorage.removeItem('elio-open'); detail(pre); }
}

async function detail(id) {
  const box = $('#cdet'); box.innerHTML = '<div class="skeleton" style="height:240px"></div>';
  const d = await api.customer(id).catch((e) => { box.innerHTML = `<p class="err-text">${esc(errorText(e))}</p>`; });
  if (!d) return;
  const p = d.profile, m = d.membership;
  box.innerHTML = `<div class="big">${esc(p.full_name)}</div><p class="note" style="margin:2px 0 12px">${esc(p.member_id)} · ${esc(prettyPhone(p.phone))} · kayıt: ${esc({ app: 'uygulama', reception: 'resepsiyon', import: 'içe aktarma' }[p.source])} · ${p.kvkk_accepted ? 'KVKK onaylı' : 'KVKK onayı yok'} · kampanya SMS: ${p.marketing_sms ? 'evet' : 'hayır'}</p>
    <div class="grid2"><div class="card light"><span class="note">Seviye</span><div class="big" style="font-size:22px">${esc(m.tier?.name_tr || 'Üye')}</div><span class="note">Toplam ${money(m.spend)}${m.start ? ` · ilk ödeme ${esc(day(m.start))}` : ''}${m.next && m.state !== 'new' ? ` · ${esc(m.next.name_tr)} için ${money(m.next.remaining)} (son gün ${esc(day(m.next.deadline))})` : ''}</span></div>
    <div class="card light"><span class="note">Kredi</span><div class="big" style="font-size:22px">${money(d.credit)}</div></div></div>
    <h3 style="margin-top:16px">Hediyeler</h3>${d.gifts.map((g) => `<div class="note">• ${esc(g.title_tr)}${g.expires_on ? ' · son gün ' + esc(day(g.expires_on)) : ''}</div>`).join('') || '<p class="note">Aktif hediye yok.</p>'}
    <form id="gf" class="stack card light" style="margin-top:12px"><b>Hediye tanımla</b>
      <input id="gt" placeholder="Hediye (Türkçe), ör. Doğum günü: Kaş Laminasyonu %50"><input id="ge" placeholder="Gift (English, isteğe bağlı)">
      <div class="grid2"><select id="gk"><option value="manual">Genel</option><option value="birthday">Doğum günü</option><option value="tier">Seviye hediyesi</option><option value="campaign">Kampanya</option><option value="referral">Arkadaş daveti</option></select>
      <input id="gx" type="date" aria-label="Son gün"></div><button class="btn sm">Hediyeyi ekle</button></form>`;
  $('#gf').onsubmit = (e) => { e.preventDefault(); busy($('#gf .btn'), async () => {
    try { await api.issueGift(id, $('#gt').value, $('#ge').value, $('#gx').value, $('#gk').value); toast('Hediye eklendi; müşteri uygulamada görür'); detail(id); } catch (x) { fail(x); } }); };
}

// ----------------------------------------------------------------- services
async function pageServices() {
  const s = await api.getSettings();
  const byCat = (cid) => s.services.filter((x) => x.category_id === cid);
  page.innerHTML = `<h1>Hizmetler ve fiyatlar</h1><p class="note" style="margin:0 0 18px">Değişiklik kaydedildiği anda müşteri uygulamasında görünür. Pasif yapılan hizmet listeden kalkar.</p>
    ${s.categories.map((c) => `<details class="acc"><summary><span class="ico-badge" data-ico-of="${c.id}">${icon(c.icon)}</span><span class="grow"><b>${esc(c.name_tr)}</b><span class="note">${esc(c.group)} · ${byCat(c.id).length} hizmet</span></span></summary>
      <div class="ico-pick" role="group" aria-label="Kategori ikonu">${ICONS.map(([k, l]) => `<button type="button" title="${esc(l)}" aria-label="${esc(l)}" aria-pressed="${k === c.icon}" data-ico="${k}" data-cat="${c.id}">${icon(k, 22)}</button>`).join('')}</div>
      <div class="body svc-list">${byCat(c.id).map((x) => row(x, c.id)).join('')}${row({ id: '', name_tr: '', name_en: '', note_tr: '', price: '', old_price: '', active: true }, c.id)}</div></details>`).join('')}`;
  function row(x, cid) {
    const f = (label, html, cls = '') => `<label class="f ${cls}"><span>${label}</span>${html}</label>`;
    return `<div class="svc-ed${x.id ? '' : ' new'}" data-sid="${x.id}" data-cat="${cid}">
      ${f(x.id ? 'Ad (TR)' : 'Yeni hizmet ekle', `<input data-f="name_tr" value="${esc(x.name_tr)}" placeholder="${x.id ? '' : 'Hizmet adı'}">`, 'n-tr')}
      ${f('Ad (EN)', `<input data-f="name_en" value="${esc(x.name_en)}">`, 'n-en')}
      ${f('Not', `<input data-f="note_tr" value="${esc(x.note_tr || '')}">`, 'n-note')}
      ${f('Bölüm', `<select data-f="segment">${[['', 'Herkes'], ['kadin', 'Kadın'], ['erkek', 'Erkek']].map(([k, l]) => `<option value="${k}" ${(x.segment || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`, 'n-seg')}
      ${f('Fiyat ₺', `<input data-f="price" type="number" min="0" step="1" inputmode="numeric" value="${esc(x.price)}">`, 'n-price')}
      ${f('Eski fiyat ₺', `<input data-f="old_price" type="number" min="0" step="1" inputmode="numeric" value="${esc(x.old_price || '')}">`, 'n-old')}
      <div class="n-act"><label class="chk"><input data-f="active" type="checkbox" ${x.active ? 'checked' : ''}> Aktif</label><button type="button" class="btn sm ${x.id ? 'ghost' : 'gold'}" data-save>${x.id ? 'Kaydet' : 'Ekle'}</button></div>
    </div>`;
  }
  page.onclick = (e) => {
    const ic = e.target.closest('[data-ico]');
    if (ic) {
      const cat = Number(ic.dataset.cat), key = ic.dataset.ico;
      api.setCategoryIcon(cat, key).then(() => {
        $$(`[data-ico][data-cat="${cat}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === ic)));
        $(`[data-ico-of="${cat}"]`).innerHTML = icon(key);
        toast('İkon kaydedildi');
      }, fail);
      return;
    }
    const b = e.target.closest('[data-save]'); if (!b) return;
    const tr = b.closest('.svc-ed'), v = (f) => $(`[data-f=${f}]`, tr);
    const p = { category_id: Number(tr.dataset.cat), name_tr: v('name_tr').value, name_en: v('name_en').value, note_tr: v('note_tr').value, segment: v('segment').value, price: v('price').value, old_price: v('old_price').value, active: v('active').checked };
    if (tr.dataset.sid) p.id = Number(tr.dataset.sid);
    busy(b, async () => { try { await api.saveService(p); toast('Kaydedildi'); if (!p.id) route(); } catch (x) { fail(x); } });
  };
}

// ----------------------------------------------------------------- rules
async function pageRules() {
  const s = await api.getSettings(), st = s.settings;
  page.innerHTML = `<h1>Kurallar ve hediyeler</h1><p class="note" style="margin:0 0 18px;max-width:70ch">Seviye, müşterinin ilk ödemesinden itibaren yaptığı toplam ödemeyle belirlenir (alt sınır 0 = ilk ödemeyle). Hediye hedefi, ilk ödemeden itibaren belirtilen ay içinde tutturulmalıdır; hedefe ulaşan müşteriye hizmet hediyesi bir kez verilir. İndirim yoktur. Kaydettiğiniz anda tüm üyelerin seviyesi yeni kurala göre hesaplanır.</p>
    <form id="rf" class="stack"><div class="tiers">${s.tiers.map((t) => `<div class="card tier-ed" data-key="${esc(t.key)}">
      <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0">${esc(t.name_tr)}</h2>
        <label class="chk"><input data-f="active" type="checkbox" ${t.active ? 'checked' : ''}> Aktif</label></div>
      <div class="tier-nums"><div><label>Alt sınır ₺</label><input data-f="min_spend" type="number" min="0" value="${esc(t.min_spend)}"></div>
        <div><label>Süre (ay)</label><input data-f="period_months" type="number" min="1" max="60" value="${esc(t.period_months)}"></div>
        <div><label>Hediye ₺</label><input data-f="gift_amount" type="number" min="0" value="${esc(t.gift_amount)}"></div></div>
      <div><label>Hediye için harcama ₺ <span class="note">(boş = alt sınır)</span></label><input data-f="gift_min_spend" type="number" min="1" value="${esc(t.gift_min_spend ?? '')}"></div>
      <div><label>Avantaj (TR)</label><textarea data-f="benefit_tr" rows="1">${esc(t.benefit_tr)}</textarea></div>
      <div><label>Avantaj (EN)</label><textarea data-f="benefit_en" rows="1">${esc(t.benefit_en)}</textarea></div></div>`).join('')}</div>
    <div class="card grid2"><div><label for="gv">Seviye hediyesi kaç ay geçerli</label><input id="gv" type="number" min="1" max="12" value="${esc(st.tier_gift_valid_months)}"></div>
      <div><label for="cs">Kulüp başlangıç tarihi <span class="note">(bu tarihten önceki ödemeler sayılmaz; boş = hepsi)</span></label><input id="cs" type="date" value="${esc(st.club_start || '')}"></div>
      <label class="check" style="grid-column:1/-1"><input type="checkbox" id="ds" ${st.tier_deadline_strict ? 'checked' : ''}><span>Hedef, süresi içinde tutturulmazsa o seviye kaçar (kapalıysa süre sadece hedef olarak gösterilir)</span></label>
      <div><label for="wa">Salon WhatsApp numarası (randevu butonu)</label><input id="wa" inputmode="tel" value="${esc(st.whatsapp_phone || '')}" placeholder="05xx xxx xx xx"></div>
      <div><label for="nu">"Seviye atlamaya yakın" sınırı ₺</label><input id="nu" type="number" min="0" value="${esc(st.near_upgrade_try)}"></div>
      <div><label for="id">"Uzun süredir gelmeyen" gün</label><input id="id" type="number" min="1" value="${esc(st.idle_days)}"></div></div>
    <div class="card stack"><h2 style="margin:0">Doğum günü hediyesi</h2>
      <p class="note" style="margin:0">Doğum günü kayıtlı her üyeye otomatik verilir; müşteri uygulamada, resepsiyon profilinde görür. Yılda bir kez.</p>
      <label class="check"><input type="checkbox" id="bon" ${st.birthday_gift_enabled ? 'checked' : ''}><span>Otomatik doğum günü hediyesi açık</span></label>
      <div class="grid2"><div><label for="btr">Hediye (TR)</label><input id="btr" value="${esc(st.birthday_gift_tr)}"></div><div><label for="ben">Gift (EN)</label><input id="ben" value="${esc(st.birthday_gift_en)}"></div>
      <div><label for="bdb">Doğum gününden kaç gün önce verilsin</label><input id="bdb" type="number" min="0" max="30" value="${esc(st.birthday_days_before)}"></div>
      <div><label for="bvd">Doğum gününden sonra kaç gün geçerli</label><input id="bvd" type="number" min="1" max="90" value="${esc(st.birthday_valid_days)}"></div></div></div>
    <div class="card stack"><h2 style="margin:0">Arkadaş daveti</h2>
      <p class="note" style="margin:0">Her üyenin davet kodu üye numarasıdır. Yeni bir kişi bu kodla üye olup Dr Clinic'te ilk ödemesi içe aktarıldığında iki tarafa da hediye verilir. Salonun eski müşterileri davet sayılmaz.</p>
      <label class="check"><input type="checkbox" id="ron" ${st.referral_enabled ? 'checked' : ''}><span>Arkadaş daveti açık</span></label>
      <div class="grid2"><div><label for="rgt">Davet edene hediye (TR)</label><input id="rgt" value="${esc(st.referral_gift_tr)}"></div><div><label for="rge">Davet edene hediye (EN)</label><input id="rge" value="${esc(st.referral_gift_en)}"></div>
      <div><label for="rwt">Yeni üyeye hoş geldin hediyesi (TR)</label><input id="rwt" value="${esc(st.referral_welcome_tr)}"></div><div><label for="rwe">Hoş geldin hediyesi (EN)</label><input id="rwe" value="${esc(st.referral_welcome_en)}"></div>
      <div><label for="rms">Hediye için en az ilk harcama ₺</label><input id="rms" type="number" min="0" value="${esc(st.referral_min_spend)}"></div>
      <div><label for="rvd">Hediyeler kaç gün geçerli</label><input id="rvd" type="number" min="1" max="365" value="${esc(st.referral_valid_days)}"></div></div></div>
    <button class="btn gold" style="justify-self:start">Kaydet</button></form>`;
  const grow = (el) => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; };
  $$('.tier-ed textarea').forEach((el) => { grow(el); el.addEventListener('input', () => grow(el)); });
  $('#rf').onsubmit = (e) => { e.preventDefault();
    const tiers = $$('[data-key]').map((tr) => ({ key: tr.dataset.key, min_spend: $('[data-f=min_spend]', tr).value, period_months: $('[data-f=period_months]', tr).value, gift_amount: $('[data-f=gift_amount]', tr).value, gift_min_spend: $('[data-f=gift_min_spend]', tr).value,
      benefit_tr: $('[data-f=benefit_tr]', tr).value, benefit_en: $('[data-f=benefit_en]', tr).value, active: $('[data-f=active]', tr).checked }));
    busy($('#rf .btn.gold'), async () => { try {
      await api.saveSettings({ tiers, tier_gift_valid_months: Number($('#gv').value), club_start: $('#cs').value, tier_deadline_strict: $('#ds').checked, whatsapp_phone: $('#wa').value, near_upgrade_try: Number($('#nu').value), idle_days: Number($('#id').value),
        birthday_gift_enabled: $('#bon').checked, birthday_gift_tr: $('#btr').value, birthday_gift_en: $('#ben').value,
        birthday_days_before: Number($('#bdb').value), birthday_valid_days: Number($('#bvd').value),
        referral_enabled: $('#ron').checked, referral_gift_tr: $('#rgt').value, referral_gift_en: $('#rge').value,
        referral_welcome_tr: $('#rwt').value, referral_welcome_en: $('#rwe').value,
        referral_min_spend: Number($('#rms').value), referral_valid_days: Number($('#rvd').value) });
      toast('Kurallar kaydedildi; tüm seviyeler güncellendi'); } catch (x) { fail(x); } });
  };
}

// ----------------------------------------------------------------- cards
async function pageCards() {
  const c = await api.cards();
  const latest = c.batches[0];
  page.innerHTML = `<h1>Fiziksel kartlar</h1><p class="note" style="margin:0 0 18px;max-width:70ch">Baskı için benzersiz kodlar üretin. Matbaa her kodu bir kartın üzerine QR olarak basar. Kartlar boş teslim edilir, resepsiyon kartı müşteriye verirken okutup hesabına bağlar.</p>
    <div class="grid2"><div class="card"><h2>Yeni baskı partisi</h2><form id="gc" class="row"><input id="gn" type="number" min="1" max="2000" value="100" style="max-width:140px" aria-label="Adet"><button class="btn">Kod üret</button></form>
      <h3 style="margin-top:18px">Partiler</h3>${c.batches.length ? `<table><thead><tr><th>Parti</th><th class="r">Toplam</th><th class="r">Boşta</th><th class="r">Bağlı</th><th>Tarih</th></tr></thead><tbody>${c.batches.map((b) =>
        `<tr><td><button class="link" data-batch="${b.batch}">#${b.batch}</button></td><td class="r num">${b.total}</td><td class="r num">${b.stock}</td><td class="r num">${b.assigned}</td><td>${esc(day(b.created_at))}</td></tr>`).join('')}</tbody></table>` : '<p class="note">Henüz kod üretilmedi.</p>'}</div>
    <div class="card" id="bk">${latest ? batchView(latest.batch, c.cards) : '<p class="note" style="margin:0">Kodlar burada listelenir.</p>'}</div></div>`;
  $('#gc').onsubmit = (e) => { e.preventDefault(); busy($('#gc .btn'), async () => { try { const r = await api.generateCards(Number($('#gn').value)); toast(`${r.codes.length} kod üretildi (parti #${r.batch})`); route(); } catch (x) { fail(x); } }); };
  $$('[data-batch]').forEach((b) => (b.onclick = async () => { const r = await api.cards(Number(b.dataset.batch)); $('#bk').innerHTML = batchView(b.dataset.batch, r.cards); bindCopy(r.cards); }));
  bindCopy(c.cards);
  function batchView(batch, cards) {
    return `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Parti #${esc(batch)}</h2><button class="btn ghost sm" id="cp">Matbaa için CSV kopyala</button></div>
      <div class="codes" style="margin-top:12px">${cards.map((k) => `${esc(k.code)}  ${k.status === 'stock' ? 'boşta' : k.status === 'assigned' ? 'bağlı · ' + esc(k.customer || '') : 'iptal'}`).join('\n')}</div>`;
  }
  function bindCopy(cards) { const b = $('#cp'); if (b) b.onclick = () => navigator.clipboard.writeText('kod\n' + cards.filter((k) => k.status === 'stock').map((k) => k.code).join('\n')).then(() => toast('Boştaki kodlar kopyalandı')); }
}

// ----------------------------------------------------------------- gift cards
async function pageGiftCards() {
  let filter = sessionStorage.getItem('elio-gift-f') || 'all', q = '';
  const o = await api.giftOverview(filter, q), t = o.totals;
  const FIL = [['all', 'Tümü'], ['inactive', 'Satılmamış'], ['active', 'Etkin'], ['empty', 'Bitti'], ['expired', 'Süresi doldu']];
  const ST = { inactive: 'Satılmamış', active: 'Etkin', empty: 'Bitti', expired: 'Süresi doldu', void: 'İptal' };
  page.innerHTML = `<h1>Hediye kartları</h1><p class="note" style="margin:0 0 18px;max-width:72ch">Kişiye bağlı değildir; kartı getiren kullanır. Kart satılana kadar değersizdir: resepsiyon satışta okutup tutarı yazarak etkinleştirir, sonra her ziyarette harcanan tutarı düşer.</p>
    <div class="kpis">${[['Satılan tutar', money(t.sold_amount)], ['Harcanan', money(o.spent)], ['Kartlarda kalan', money(t.outstanding)], ['Etkin kart', t.active], ['Satılmamış kart', t.inactive], ['30 gün içinde dolacak', t.expiring_soon]]
      .map(([l, v]) => `<div class="kpi"><span class="note">${l}</span><b>${v}</b></div>`).join('')}</div>
    <div class="card" style="margin-top:16px" id="gpacks"><h2>Davet paketleri</h2><p class="note" style="margin:0">Yükleniyor…</p></div>
    <div class="grid2" style="margin-top:16px">
      <div class="card"><h2>Kart ekle</h2>
        <p class="note" style="margin:0 0 10px">İsteğe bağlı: matbaanın kod listesini önceden yükleyebilirsiniz. Yüklemeseniz de olur; resepsiyon yeni bir kartı ilk okuttuğunda satışla birlikte kaydedilir.</p>
        <form id="gr" class="stack"><textarea id="grc" rows="5" placeholder="ABC12345&#10;ABC12346&#10;…" aria-label="Kart kodları"></textarea>
          <div class="row" style="flex-wrap:nowrap"><input id="grb" placeholder="Parti adı (isteğe bağlı)" aria-label="Parti adı"><button class="btn">Kaydet</button></div></form>
        <details style="margin-top:14px"><summary class="link">Kodları sistem üretsin (matbaaya verilecek)</summary><p class="note" style="margin:8px 0 0">Kodlar kart numarası + 3 harf olur, örn. <b>1001-KMT</b>. Okuması ve yazması kolaydır; harfler sayesinde başka kartın kodu tahmin edilemez.</p>
          <form id="gg" class="row" style="margin-top:10px;flex-wrap:nowrap"><input id="ggn" type="number" min="1" max="2000" value="100" style="max-width:120px" aria-label="Adet"><button class="btn ghost">Kod üret</button></form>
          <div id="ggo"></div></details></div>
      <div class="card"><h2>Geçerlilik süresi</h2><p class="note" style="margin:0 0 10px">Etkinleştirildiği günden itibaren. Değişiklik sadece bundan sonra etkinleştirilen kartlara uygulanır.</p>
        <form id="gv" class="row" style="flex-wrap:nowrap"><select id="gvm" aria-label="Geçerlilik süresi">${[0, 6, 12, 24, 36, 60].map((m) => `<option value="${m}" ${m === o.valid_months ? 'selected' : ''}>${m === 0 ? 'Süresiz (bitiş tarihi yok)' : m < 12 ? m + ' ay' : m / 12 + ' yıl'}</option>`).join('')}</select><button class="btn ghost">Kaydet</button></form>
        <h3 style="margin-top:18px">Resepsiyonda kullanım</h3><p class="note" style="margin:0">Kart, müşteri arama kutusunda okutulur ya da kodu yazılır. Satış ve ödeme ayrıca Dr Clinic'e "Hediye Kartı" olarak girilir.</p></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Kartlar</h2>
      <div class="seg" id="gf">${FIL.map(([k, l]) => `<button data-f="${k}" aria-pressed="${k === filter}">${l}</button>`).join('')}</div></div>
      <input id="gq" class="search" placeholder="Kod veya isim ara" style="margin:12px 0" aria-label="Kod veya isim ara" autocomplete="off">
      <div id="gl"></div></div>
    <div class="card" id="gd" style="margin-top:16px" hidden></div>`;
  const list = (cards) => { $('#gl').innerHTML = cards.length ? `<div class="scroll mini"><table><thead><tr><th>Kod</th><th>Tür</th><th>Kime verildi</th><th>Durum</th><th class="r">İlk tutar</th><th class="r">Bakiye</th><th>Etkinleştirme</th><th>Son gün</th></tr></thead><tbody>${cards.map((g) =>
    `<tr><td><button class="link num" data-g="${esc(g.code)}">${esc(g.code)}</button></td><td>${(g.kind === 'event_friend' ? (/^6/.test(g.code) ? 'Davet · kahverengi' : 'Davet · krem') : { event_main: 'Davet · yeşil' }[g.kind]) || 'Hediye'}</td><td>${g.holder_name ? esc(g.holder_name) : g.pack ? esc(g.pack.owner_name) + ' <span class="note">(paket)</span>' : '<span class="note">—</span>'}</td><td><span class="pill">${ST[g.state] || g.state}</span></td><td class="r num">${g.initial_amount ? money(g.initial_amount) : '—'}</td><td class="r num">${g.state === 'inactive' ? '—' : money(g.balance)}</td>
      <td>${g.activated_at ? esc(day(g.activated_at)) + (g.activated_by ? ' · ' + esc(g.activated_by) : '') : '—'}</td><td>${g.expires_at ? esc(day(g.expires_at)) : g.state === 'inactive' ? '—' : 'süresiz'}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="note" style="margin:0">Kart yok.</p>'; };
  list(o.cards);
  api.giftPacks().then((packs) => {
    const box = $('#gpacks'); if (!box) return;
    if (!packs.length) { box.innerHTML = '<h2>Davet paketleri</h2><p class="note" style="margin:0">Henüz paket yok. Resepsiyonda paketin yeşil kartını okutunca "Davet paketi oluştur" formu açılır.</p>'; return; }
    const came = packs.reduce((a, p) => a + Number(p.friends_came), 0), total = packs.reduce((a, p) => a + Number(p.friends_total), 0);
    box.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Davet paketleri</h2><span class="note">${packs.length} paket · gelen arkadaş <b>${came} / ${total}</b></span></div>
      <div class="scroll mini" style="margin-top:10px"><table><thead><tr><th>Davet sahibi</th><th>Telefon</th><th>Etkinlik</th><th>Yeşil kart</th><th>Gelen arkadaş</th><th class="r">Açık / kilitli</th></tr></thead><tbody>${packs.map((p) =>
        `<tr><td>${esc(p.owner_name)}</td><td>${p.owner_phone ? esc(prettyPhone(p.owner_phone)) : '—'}</td><td>${esc(p.event || '—')}</td><td><button class="link num" data-g="${esc(p.main?.code || '')}">${esc(p.main?.code || '')}</button></td>
         <td><b>${p.friends_came}</b> / ${p.friends_total}</td><td class="r num">${money(Math.max(Number(p.main?.balance || 0) - Number(p.main?.locked || 0), 0))} / ${money(p.main?.locked || 0)}</td></tr>`).join('')}</tbody></table></div>`;
  }).catch(() => {});
  const refresh = async () => { try { list((await api.giftOverview(filter, q)).cards); } catch (x) { fail(x); } };
  $('#gf').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; sessionStorage.setItem('elio-gift-f', filter);
    $$('#gf button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); refresh(); };
  let tm; $('#gq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { q = e.target.value; refresh(); }, 250); };
  $('#gr').onsubmit = (e) => { e.preventDefault(); const codes = $('#grc').value.split(/[\n,;\t]+/).map((x) => x.trim()).filter(Boolean);
    if (!codes.length) return toast('Kod yapıştırın', { kind: 'error' });
    busy($('#gr .btn'), async () => { try { const r = await api.giftRegister(codes, $('#grb').value); toast(`${r.added} kart eklendi${r.skipped ? ` · ${r.skipped} zaten kayıtlı` : ''}${r.invalid ? ` · ${r.invalid} geçersiz` : ''}`); route(); } catch (x) { fail(x); } }); };
  $('#gg').onsubmit = (e) => { e.preventDefault(); busy($('#gg .btn'), async () => { try {
    const r = await api.giftGenerate(Number($('#ggn').value));
    $('#ggo').innerHTML = `<div class="row" style="justify-content:space-between;margin-top:12px"><b>${r.codes.length} kod üretildi</b><button class="btn ghost sm" id="ggc">Matbaa için kopyala</button></div><div class="codes" style="margin-top:8px">${r.codes.map(esc).join('\n')}</div>`;
    $('#ggc').onclick = () => navigator.clipboard.writeText('kod\n' + r.codes.join('\n')).then(() => toast('Kodlar kopyalandı'));
    refresh(); } catch (x) { fail(x); } }); };
  $('#gv').onsubmit = (e) => { e.preventDefault(); busy($('#gv .btn'), async () => { try { await api.giftValidity(Number($('#gvm').value)); toast('Geçerlilik süresi kaydedildi'); } catch (x) { fail(x); } }); };
  page.onclick = async (e) => {
    const b = e.target.closest('[data-g]'); if (b) return detail(b.dataset.g);
    const rv = e.target.closest('[data-rv]'); if (!rv) return;
    if (!rv.dataset.sure) { rv.dataset.sure = '1'; rv.textContent = 'emin misiniz? tekrar basın'; return; }
    try { const g = await api.giftReverse(Number(rv.dataset.rv)); toast('İşlem geri alındı'); show(g); refresh(); } catch (x) { fail(x); }
  };
  async function detail(code) { try { show(await api.giftLookup(code)); } catch (x) { fail(x); } }
  async function show(g) {
    const box = $('#gd'); box.hidden = false;
    const kind = { activate: 'Etkinleştirildi', redeem: 'Harcandı', reverse: 'Geri alındı', void: 'İptal' };
    box.innerHTML = `<div class="gift-detail"><div class="gift-qr">${await qrSvg(g.code)}</div><div class="grow">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0" class="num">${esc(g.code)}</h2><span class="pill">${ST[g.state] || g.state}</span></div>
      <p class="note">${g.holder_name ? `Kime verildi: <b>${esc(g.holder_name)}</b><br>` : ''}${g.state === 'inactive' ? 'Henüz satılmadı.' : `İlk tutar ${money(g.initial_amount)} · bakiye <b>${money(g.balance)}</b>${g.expires_at ? ` · son gün ${esc(day(g.expires_at))}` : ''}`}</p>
      ${(g.history || []).map((t) => `<div class="row note" style="justify-content:space-between;padding:6px 0;border-top:1px solid var(--line);flex-wrap:nowrap">
        <span>${esc(dateTime(t.at))} · ${kind[t.kind] || t.kind}${t.staff ? ' · ' + esc(t.staff) : ''}</span>
        <span class="num">${t.amount > 0 ? '+' : ''}${money(t.amount)} ${(t.kind === 'redeem' || t.kind === 'activate') && !t.reversed ? `<button class="link" data-rv="${t.id}">geri al</button>` : t.reversed ? '<i>geri alındı</i>' : ''}</span></div>`).join('') || '<p class="note">Hareket yok.</p>'}
    </div></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

// ----------------------------------------------------------------- staff
async function pageStaff() {
  const list = await api.staffList();
  const roles = { owner: 'Sahip', admin: 'Yönetici', reception: 'Resepsiyon' };
  page.innerHTML = `<h1>Personel</h1><p class="note" style="margin:0 0 18px;max-width:70ch">Personel kendi cep numarası ve şifresiyle giriş yapar. Yeni personele veya şifresini unutana "şifre ver" ile geçici şifre verin; kişi ilk girişte kendi şifresini belirler. Resepsiyon sadece resepsiyon panelini, yönetici ve sahip her iki paneli kullanır.${me.role !== 'owner' ? ' Yönetici ve sahip ekleyip değiştirmek sadece sahibin yetkisindedir.' : ''}</p>
    <div class="grid2"><div class="card"><table><thead><tr><th>Ad</th><th>Telefon</th><th>Rol</th><th>Durum</th><th></th></tr></thead><tbody>
      ${list.map((s) => `<tr><td>${esc(s.full_name)}</td><td>${esc(prettyPhone(s.phone))}</td><td>${roles[s.role]}</td><td>${s.active ? 'aktif' : 'pasif'}</td>
        <td><button class="link" data-edit='${esc(JSON.stringify(s))}'>düzenle</button>${s.active && (me.role === 'owner' || s.role === 'reception') ? ` · <button class="link" data-pw="${esc(s.id)}" data-name="${esc(s.full_name)}">şifre ver</button>` : ''}</td></tr>`).join('')}</tbody></table><div id="spw"></div></div>
    <form class="card stack" id="sf"><h2 style="margin:0">Personel ekle / düzenle</h2>
      <div><label for="sp">Cep telefonu</label><input id="sp" inputmode="tel" placeholder="05xx xxx xx xx"></div><div><label for="sn">Ad soyad</label><input id="sn"></div>
      <div><label for="sr">Rol</label><select id="sr"><option value="reception">Resepsiyon</option>${me.role === 'owner' ? '<option value="admin">Yönetici</option><option value="owner">Sahip</option>' : ''}</select></div>
      <label class="check"><input type="checkbox" id="sa" checked><span>Aktif</span></label><button class="btn">Kaydet</button></form></div>`;
  $$('[data-pw]').forEach((b) => (b.onclick = () => busy(b, async () => {
    try { const r = await api.staffPassword(b.dataset.pw);
      $('#spw').innerHTML = `<div class="alert" style="margin-top:12px"><b>${esc(b.dataset.name)} · geçici şifre: <span class="num" style="font-size:20px;letter-spacing:.08em;user-select:all">${esc(r.password)}</span></b>
        <p class="note" style="margin:4px 0 0">Kişiye söyleyin; sayfadan çıkınca bir daha gösterilmez. Telefon numarası ve bu şifreyle girer, sonra kendi şifresini belirler.</p></div>`;
    } catch (x) { fail(x); } })));
  $$('[data-edit]').forEach((b) => (b.onclick = () => { const s = JSON.parse(b.dataset.edit); $('#sp').value = s.phone; $('#sn').value = s.full_name; $('#sr').value = s.role; $('#sa').checked = s.active; $('#sn').focus(); }));
  $('#sf').onsubmit = (e) => { e.preventDefault(); busy($('#sf .btn'), async () => { try { await api.saveStaff($('#sp').value, $('#sn').value, $('#sr').value, $('#sa').checked); toast('Kaydedildi'); route(); } catch (x) { fail(x); } }); };
}
