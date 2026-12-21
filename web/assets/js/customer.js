// ELIO ROOM Club — customer app
import { icon } from './lib/icons.js';
import { connect } from './lib/api.js';
import { $, $$, esc, money, day, dayParts, normPhone, prettyPhone, toast, qrSvg, busy, otpBoxes } from './lib/util.js';
import { errorText } from './lib/errors.js';

const api = connect('customer');
const screen = $('#screen'), tabs = $('#tabs'), sheet = $('#sheet');
const LOGO = '/assets/img/logo.jpg';

const T = {
  tr: {
    welcome: 'Hoş geldin', welcomeSub: 'E-posta adresin ve şifrenle giriş yap.', email: 'E-posta', password: 'Şifre', password2: 'Şifre (tekrar)', pwHint: 'En az 8 karakter',
    signIn: 'Giriş yap', signUp: 'Üye ol', noAccount: 'Hesabın yok mu?', haveAccount: 'Zaten üye misin?', forgot: 'Şifremi unuttum',
    forgotTxt: 'Resepsiyondan geçici şifre iste. Giriş yaptıktan sonra kendi şifreni belirlersin.', joinStart: 'Üyeliğini başlat', joinStartSub: 'Önce e-posta ve şifre belirle.',
    newPwTitle: 'Kendi şifreni belirle', newPwSub: 'Geçici şifreyle giriş yaptın. Devam etmek için sadece senin bildiğin yeni bir şifre seç.', save: 'Kaydet',
    changePw: 'Şifre değiştir', pwSaved: 'Şifren değiştirildi', phoneNote: 'Salondaki kaydınla eşleşmesi için salona verdiğin numarayı yaz.',
    pendTitle: 'Hesabın onay bekliyor', pendSub: 'Bir sonraki ziyaretinde bu QR kodu resepsiyona göster. Onaylandıktan sonra seviyen, ödemelerin ve hediyelerin burada görünür.',
    phone: 'Cep telefonu', sendCode: 'Kod gönder', codeTitle: 'SMS kodunu gir', codeSub: '{p} numarasına 6 haneli bir kod gönderdik.',
    verify: 'Doğrula', resendIn: 'Yeni kod {s} sn sonra', resend: 'Kodu tekrar gönder', resent: 'Yeni kod gönderildi', changeNo: 'Numarayı değiştir',
    joinTitle: 'Kulübe katıl', joinSub: 'Kartını oluşturmak için birkaç bilgi yeterli.', consentTitle: 'Hoş geldin, {n}', consentSub: 'Salon kaydın bulundu. Devam etmek için onayın gerekli.',
    name: 'Ad soyad', bday: 'Doğum günü (isteğe bağlı)', bdayNote: 'Doğum gününde sana özel bir hediye için.',
    kvkk: 'Kişisel verilerimin işlenmesine ilişkin <a href="/kvkk.html" target="_blank" rel="noopener">Aydınlatma Metni</a>\'ni okudum.',
    mkt: 'Kampanya ve fırsatlardan SMS ile haberdar olmak istiyorum (isteğe bağlı).', create: 'Devam et',
    hi: 'Merhaba', member: 'Üye', tapQr: 'QR için karta dokun', spent: 'Toplam harcaman', spentSince: '{d} tarihindeki ilk ödemenden beri', toNext: '{t} için {x} daha', toGift: '{g} hediye için {x} daha', plusGift: '+ {g} hediye', firstPay: 'ilk ödemeyle', giftAt: '{x} harcamada {g} hediye', giftWon: 'Hediye kazanıldı · {d}', bronzeFirst: 'İlk ödemenle {t} üye olursun.', byDay: 'son gün {d} · {n} gün kaldı', top: 'En üst seviyedesin. Tebrikler!',
    closed: 'Bu dönemin hedef süreleri doldu. Toplamın korunur; yeni hedefler yakında.', startHint: 'İlk ödemenden itibaren {m} ay içinde {x} harcarsan {t} olursun.',
    within: '{m} ay içinde', reached: 'Ulaşıldı · {d}', missed: 'Süresi doldu', until2: 'Son gün {d}', giftOf: '{x} değerinde hizmet hediyesi',
    perks: 'Nasıl çalışır?', perksBody: 'Seviyen, ilk ödemenden itibaren yaptığın harcamalarla belirlenir. Her hedefe ulaştığında bir hizmet hediyesi kazanırsın (bir kez). Hediyeler nakit değildir, faturadan düşülmez ve {m} ay geçerlidir.',
    total: 'Toplam', refund: 'İade', pastGifts: 'Geçmiş hediyeler', g_used: 'Kullanıldı', g_expired: 'Süresi doldu', g_cancelled: 'İptal', credit: 'Kredi bakiyen', gifts: 'Hediyeler', next: 'Sıradaki randevun', none: 'Planlanmış randevun yok.',
    home: 'Ana sayfa', appts: 'Randevular', svc: 'Hizmetler', giftsTab: 'Hediyeler',
    book: 'WhatsApp ile randevu al', bookMsg: 'Merhaba, ELIO ROOM\'dan randevu almak istiyorum. Üye no: {id}', upcoming: 'Yaklaşan', visits: 'Geçmiş ziyaretler', noVisits: 'Henüz ziyaret kaydı yok.',
    services: 'Hizmetler ve fiyatlar', from: '{p}\'den başlayan', nSvc: '{n} hizmet', ourSvc: 'Hizmetlerimiz', seeAll: 'Tümü', svcLead: 'Her bakım, uzman ellerde ve sakin bir ortamda.', nCat: '{n} kategori', seg_kadin: 'Kadın', seg_erkek: 'Erkek', segPick: 'Önce seçin:',
    giftsTitle: 'Hediyelerin', until: 'Son gün', noGift: 'Şu an aktif hediyen yok.', refTitle: 'Arkadaşını davet et', refSub: 'Arkadaşın bu bağlantıyla üye olup ilk işlemini yaptığında sen "{g}", o da "{w}" kazanır.', copy: 'Kopyala', copied: 'Kopyalandı', share: 'Davet gönder', shareMsg: 'ELIO ROOM Club\'a katıl, ilk işleminde hoş geldin hediyen hazır: {l}', refStats: '{i} davet · {r} hediye kazandın', refCode: 'Davet kodun',
    refField: 'Davet kodu (isteğe bağlı)', refBy: '{n} seni davet etti. İlk işleminde "{w}" seni bekliyor.', kind_birthday: 'Doğum günü', kind_referral: 'Davet', kind_tier: 'Seviye', kind_campaign: 'Kampanya', kind_manual: 'Hediye', bdayHi: 'İyi ki doğdun, {n}!', bdaySoon: 'Doğum günün yaklaşıyor, {n}!', bdaySub: 'Doğum günü hediyen hazır. Bir sonraki ziyaretinde resepsiyona söylemen yeterli.',
    showQr: 'Bu kodu resepsiyonda göster', close: 'Kapat', profile: 'Profil', since: 'Üyelik başlangıcı', lang: 'Dil', notif: 'Bildirimler',
    remind: 'Randevu hatırlatmaları salondan SMS ile gelir.', mktShort: 'Kampanya SMS izni', saved: 'Kaydedildi', logout: 'Çıkış yap',
    install: 'Ana ekrana ekle', installSub: 'Safari\'de Paylaş ▸ Ana Ekrana Ekle; Chrome\'da ⋮ ▸ Uygulamayı yükle.', retry: 'Tekrar dene',
  },
  en: {
    welcome: 'Welcome', welcomeSub: 'Sign in with your e-mail and password.', email: 'E-mail', password: 'Password', password2: 'Password (again)', pwHint: 'At least 8 characters',
    signIn: 'Sign in', signUp: 'Join', noAccount: 'No account yet?', haveAccount: 'Already a member?', forgot: 'Forgot password',
    forgotTxt: 'Ask reception for a temporary password. After signing in you choose your own.', joinStart: 'Start your membership', joinStartSub: 'First choose an e-mail and password.',
    newPwTitle: 'Choose your password', newPwSub: 'You signed in with a temporary password. Choose a new one that only you know.', save: 'Save',
    changePw: 'Change password', pwSaved: 'Your password was changed', phoneNote: 'Use the number you gave the salon so we can match your record.',
    pendTitle: 'Your account is waiting for approval', pendSub: 'Show this QR code at reception on your next visit. After approval your tier, payments and gifts appear here.',
    phone: 'Mobile number', sendCode: 'Send code', codeTitle: 'Enter the SMS code', codeSub: 'We sent a 6-digit code to {p}.',
    verify: 'Verify', resendIn: 'New code in {s}s', resend: 'Resend code', resent: 'New code sent', changeNo: 'Change number',
    joinTitle: 'Join the club', joinSub: 'A few details and your card is ready.', consentTitle: 'Welcome, {n}', consentSub: 'We found your salon record. Please confirm to continue.',
    name: 'Full name', bday: 'Birthday (optional)', bdayNote: 'For a gift on your birthday.',
    kvkk: 'I have read the <a href="/kvkk.html" target="_blank" rel="noopener">privacy notice</a> on how my data is processed.',
    mkt: 'Send me offers and campaigns by SMS (optional).', create: 'Continue',
    hi: 'Hello', member: 'Member', tapQr: 'Tap the card for your QR', spent: 'Your total spend', spentSince: 'since your first payment on {d}', toNext: '{x} more for {t}', toGift: '{x} more for a {g} gift', plusGift: '+ {g} gift', firstPay: 'with the first payment', giftAt: '{g} gift at {x}', giftWon: 'Gift earned · {d}', bronzeFirst: 'Your first payment makes you {t}.', byDay: 'by {d} · {n} days left', top: 'You are at the top tier. Congratulations!',
    closed: 'The target dates of this period have passed. Your total is kept; new targets are coming.', startHint: 'Spend {x} within {m} months of your first payment to reach {t}.',
    within: 'within {m} months', reached: 'Reached · {d}', missed: 'Time is up', until2: 'By {d}', giftOf: 'A treatment gift worth {x}',
    perks: 'How it works', perksBody: 'Your tier is set by what you spend from your first payment on. Each target you reach gives you a treatment gift (once). Gifts are not cash, are not taken off the bill, and are valid for {m} month(s).',
    total: 'Total', refund: 'Refund', pastGifts: 'Past gifts', g_used: 'Used', g_expired: 'Expired', g_cancelled: 'Cancelled', credit: 'Credit balance', gifts: 'Gifts', next: 'Next appointment', none: 'No upcoming appointment.',
    home: 'Home', appts: 'Visits', svc: 'Services', giftsTab: 'Gifts',
    book: 'Book on WhatsApp', bookMsg: 'Hello, I would like to book at ELIO ROOM. Member no: {id}', upcoming: 'Upcoming', visits: 'Past visits', noVisits: 'No visits yet.',
    services: 'Services and prices', from: 'from {p}', nSvc: '{n} services', ourSvc: 'Our services', seeAll: 'All', svcLead: 'Every treatment in expert hands, in a calm room.', nCat: '{n} categories', seg_kadin: 'Women', seg_erkek: 'Men', segPick: 'Choose first:',
    giftsTitle: 'Your gifts', until: 'Until', noGift: 'No active gifts right now.', refTitle: 'Invite a friend', refSub: 'When your friend joins with this link and has a first visit, you get "{g}" and they get "{w}".', copy: 'Copy', copied: 'Copied', share: 'Send invite', shareMsg: 'Join ELIO ROOM Club, a welcome gift waits for your first visit: {l}', refStats: '{i} invited · {r} gifts earned', refCode: 'Your invite code',
    refField: 'Invite code (optional)', refBy: '{n} invited you. "{w}" waits for your first visit.', kind_birthday: 'Birthday', kind_referral: 'Invite', kind_tier: 'Tier', kind_campaign: 'Campaign', kind_manual: 'Gift', bdayHi: 'Happy birthday, {n}!', bdaySoon: 'Your birthday is coming, {n}!', bdaySub: 'Your birthday gift is ready. Just mention it at reception on your next visit.',
    showQr: 'Show this code at reception', close: 'Close', profile: 'Profile', since: 'Member since', lang: 'Language', notif: 'Notifications',
    remind: 'Appointment reminders come from the salon by SMS.', mktShort: 'Campaign SMS consent', saved: 'Saved', logout: 'Sign out',
    install: 'Add to home screen', installSub: 'Safari: Share ▸ Add to Home Screen. Chrome: ⋮ ▸ Install app.', retry: 'Try again',
  },
};

const state = { lang: localStorage.getItem('elio-lang') || 'tr', acct: null, catalog: null, tab: 'home', phone: null, svcSeg: {} };
const t = (k, o = {}) => (T[state.lang][k] ?? T.tr[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => o[x] ?? '');
const L = (obj, field) => obj?.[`${field}_${state.lang}`] || obj?.[`${field}_tr`] || '';
const fail = (e) => toast(errorText(e, state.lang), { kind: 'error' });

// Photos and English titles for the service groups (from the salon's own price-list artwork)
const GROUP_ART = {
  brow_lash: { img: '/assets/img/svc/brow_lash.jpg', title: 'Brow & Lash Care' },
  nails: { img: '/assets/img/svc/nails.jpg', title: 'Nail Care & Nail Art' },
  skin_laser: { img: '/assets/img/svc/skin_laser.jpg', title: 'Skin & Body Care' },
};
const groupArt = (g) => GROUP_ART[g.key] || { img: null, title: g.name_en || '' };
const groupFrom = (g) => Math.min(...g.categories.flatMap((c) => c.services.map((x) => Number(x.price))).filter((x) => x > 0));

// ------------------------------------------------------------------ boot
// Invite links look like /?ref=ER100123; keep the code until sign-up
(() => {
  const u = new URL(location.href), r = u.searchParams.get('ref');
  if (r && /^ER\d{6,}$/i.test(r)) { try { localStorage.setItem('elio-ref', r.toUpperCase()); } catch { /* private mode */ } }
  if (r) { u.searchParams.delete('ref'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
})();
const savedRef = () => { try { return localStorage.getItem('elio-ref') || ''; } catch { return ''; } };

async function boot() {
  document.documentElement.lang = state.lang;
  const session = await api.auth.session();
  if (!session) return renderLogin('in');
  await loadAccount();
}

async function loadAccount() {
  try {
    // prices are fetched fresh every time so a change in the admin panel shows at once
    const [acct, catalog] = await Promise.all([api.myAccount(), api.catalog().catch(() => state.catalog)]);
    state.acct = acct; state.catalog = catalog;
    const u = await api.auth.user();
    if (u?.user_metadata?.must_change_password) return renderNewPassword();
    if (acct.profile?.locale && !localStorage.getItem('elio-lang')) state.lang = acct.profile.locale;
    if (acct.status === 'needs_profile' || acct.status === 'needs_consent') return renderRegister();
    renderApp();
  } catch (e) {
    if (['NOT_AUTHENTICATED', 'SESSION_EXPIRED', 'STAFF_ACCOUNT'].includes(e.code)) { await api.auth.signOut(); return renderLogin('in', e.code === 'STAFF_ACCOUNT' ? e : null); }
    screen.innerHTML = `<div class="boot"><p>${esc(errorText(e, state.lang))}</p><button class="btn" id="retry">${t('retry')}</button></div>`;
    $('#retry').onclick = () => loadAccount();
  }
}

// ------------------------------------------------------------------ auth
const authHead = (small) => `<div class="auth-head${small ? ' small' : ''}"><img src="${LOGO}" alt="ELIO ROOM" class="hero-logo"><div class="mark">ELIO ROOM</div></div>`;

function renderLogin(mode, err) {
  tabs.hidden = true;
  const up = mode === 'up';
  screen.innerHTML = `${authHead(false)}
    <form class="auth-form" id="lf" novalidate>
      <div><h2 style="margin:0 0 4px">${up ? t('joinStart') : t('welcome')}</h2><p class="note" style="margin:0">${up ? t('joinStartSub') : t('welcomeSub')}</p></div>
      <div><label for="em">${t('email')}</label><input id="em" type="email" inputmode="email" autocomplete="${up ? 'email' : 'username'}" autocapitalize="off"></div>
      <div><label for="pw">${t('password')}</label><input id="pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}">${up ? `<p class="note" style="margin:4px 0 0">${t('pwHint')}</p>` : ''}</div>
      ${up ? `<div><label for="pw2">${t('password2')}</label><input id="pw2" type="password" autocomplete="new-password"></div>` : ''}
      <p class="err-text" id="le">${err ? esc(errorText(err, state.lang)) : ''}</p>
      <button class="btn block ${up ? 'gold' : ''}">${up ? t('signUp') : t('signIn')}</button>
      ${up ? '' : `<button type="button" class="link" id="fg" style="justify-self:center">${t('forgot')}</button><p class="note" id="fgt" hidden style="margin:0;text-align:center">${t('forgotTxt')}</p>`}
      <p class="note" style="text-align:center;margin:4px 0 0">${up ? t('haveAccount') : t('noAccount')} <button type="button" class="link" id="sw">${up ? t('signIn') : t('signUp')}</button></p>
    </form>`;
  $('#em').focus();
  $('#sw').onclick = () => renderLogin(up ? 'in' : 'up');
  if (!up) $('#fg').onclick = () => { $('#fgt').hidden = false; };
  $('#lf').onsubmit = (e) => {
    e.preventDefault();
    const em = $('#em').value.trim(), pw = $('#pw').value, le = $('#le');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { le.textContent = errorText({ code: 'EMAIL_INVALID' }, state.lang); return; }
    if (up && pw.length < 8) { le.textContent = errorText({ code: 'PASSWORD_WEAK' }, state.lang); return; }
    if (up && pw !== $('#pw2').value) { le.textContent = errorText({ code: 'PASSWORD_MISMATCH' }, state.lang); return; }
    if (!pw) { le.textContent = errorText({ code: 'LOGIN_INVALID' }, state.lang); return; }
    busy($('#lf .btn'), async () => {
      try { if (up) await api.auth.signUp(em, pw); else await api.auth.signIn(em, pw); await loadAccount(); }
      catch (x) { le.textContent = errorText(x, state.lang); }
    });
  };
}

function renderNewPassword() {
  tabs.hidden = true;
  screen.innerHTML = `${authHead(true)}
    <form class="auth-form" id="nf" novalidate>
      <div><h2 style="margin:0 0 4px">${t('newPwTitle')}</h2><p class="note" style="margin:0">${t('newPwSub')}</p></div>
      <div><label for="n1">${t('password')}</label><input id="n1" type="password" autocomplete="new-password"><p class="note" style="margin:4px 0 0">${t('pwHint')}</p></div>
      <div><label for="n2">${t('password2')}</label><input id="n2" type="password" autocomplete="new-password"></div>
      <p class="err-text" id="ne"></p><button class="btn block">${t('save')}</button></form>`;
  $('#n1').focus();
  $('#nf').onsubmit = (e) => {
    e.preventDefault();
    const a = $('#n1').value, b = $('#n2').value;
    if (a.length < 8) { $('#ne').textContent = errorText({ code: 'PASSWORD_WEAK' }, state.lang); return; }
    if (a !== b) { $('#ne').textContent = errorText({ code: 'PASSWORD_MISMATCH' }, state.lang); return; }
    busy($('#nf .btn'), async () => { try { await api.auth.changePassword(a); toast(t('pwSaved')); await loadAccount(); } catch (x) { $('#ne').textContent = errorText(x, state.lang); } });
  };
}

function renderRegister() {
  tabs.hidden = true;
  const isNew = state.acct.status === 'needs_profile';
  const name = state.acct.profile?.full_name?.split(' ')[0] || '';
  screen.innerHTML = `${authHead(true)}
    <form class="auth-form" id="rf" novalidate>
      <div><h2 style="margin:0 0 4px">${isNew ? t('joinTitle') : esc(t('consentTitle', { n: name }))}</h2><p class="note" style="margin:0">${isNew ? t('joinSub') : t('consentSub')}</p></div>
      ${isNew ? `<div><label for="fn">${t('name')}</label><input id="fn" autocomplete="name" required></div>
      <div><label for="fp">${t('phone')}</label><div class="tel"><span>+90</span><input id="fp" inputmode="tel" autocomplete="tel-national" placeholder="5xx xxx xx xx"></div><p class="note" style="margin:4px 0 0">${t('phoneNote')}</p></div>` : ''}
      ${!state.acct.profile?.birthday ? `<div><label for="fb">${t('bday')}</label><input id="fb" type="date" max="${new Date().toISOString().slice(0, 10)}"><p class="note" style="margin:4px 0 0">${t('bdayNote')}</p></div>` : ''}
      ${isNew ? `<div><label for="fr">${t('refField')}</label><input id="fr" autocomplete="off" autocapitalize="characters" placeholder="ER100000" value="${esc(savedRef())}"><p class="note" id="frn" style="margin:4px 0 0"></p></div>` : ''}
      <label class="check"><input type="checkbox" id="fk"><span>${t('kvkk')}</span></label>
      <label class="check"><input type="checkbox" id="fi"><span>${t('mkt')}</span></label>
      <p class="err-text" id="re"></p>
      <button class="btn block gold">${t('create')}</button>
    </form>`;
  const fr = $('#fr');
  const checkRef = async () => {
    const code = fr.value.trim().toUpperCase(); $('#frn').textContent = '';
    if (!/^ER\d{6,}$/.test(code)) return;
    try {
      const r = await api.referralLookup(code);
      if (fr.value.trim().toUpperCase() === code) $('#frn').textContent = r.valid ? t('refBy', { n: r.first_name, w: L(r, 'welcome') }) : errorText({ code: 'REFERRAL_INVALID' }, state.lang);
    } catch { /* shown on submit */ }
  };
  if (fr) { fr.addEventListener('change', checkRef); fr.addEventListener('blur', checkRef); if (fr.value) checkRef(); }
  $('#rf').onsubmit = (e) => {
    e.preventDefault();
    const nameVal = $('#fn')?.value.trim();
    if (isNew && (!nameVal || nameVal.length < 2)) { $('#re').textContent = errorText({ code: 'NAME_REQUIRED' }, state.lang); return; }
    const phoneVal = isNew ? normPhone($('#fp').value) : null;
    if (isNew && !phoneVal) { $('#re').textContent = errorText({ code: 'PHONE_INVALID' }, state.lang); return; }
    if (!$('#fk').checked) { $('#re').textContent = errorText({ code: 'KVKK_REQUIRED' }, state.lang); return; }
    busy($('#rf .btn'), async () => {
      try {
        state.acct = await api.register({ name: nameVal, phone: phoneVal, birthday: $('#fb')?.value, kvkk: true, marketing: $('#fi').checked, ref: fr?.value.trim().toUpperCase() });
        try { localStorage.removeItem('elio-ref'); } catch { /* ignore */ }
        renderApp();
      } catch (err) { $('#re').textContent = errorText(err, state.lang); }
    });
  };
}

// ------------------------------------------------------------------ app
const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z"/>',
  appts: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  svc: '<path d="M5 4h14M5 9h14M5 14h9M5 19h6"/>',
  gifts: '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M12 9v12M3 13h18M12 9c-2-5-7-4-5 0M12 9c2-5 7-4 5 0"/>',
};

function renderApp() {
  tabs.hidden = false;
  tabs.innerHTML = [['home', 'home'], ['appts', 'appts'], ['svc', 'svc'], ['gifts', 'giftsTab']].map(([k, label]) =>
    `<button data-tab="${k}" ${state.tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>${t(label)}</button>`).join('');
  ({ home: viewHome, appts: viewAppts, svc: viewServices, gifts: viewGifts })[state.tab]();
  window.scrollTo(0, 0);
}
tabs.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  state.tab = b.dataset.tab; renderApp();
  if (state.tab === 'svc') { try { state.catalog = await api.catalog(); if (state.tab === 'svc') viewServices(); } catch { /* keep the list already shown */ } }
});

// true when this year's birthday is still ahead (gift arrives a few days early)
const bdayAhead = (b) => { if (!b) return false; const n = new Date(), [, m, d] = b.split('-').map(Number);
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  let diff = (new Date(n.getFullYear(), m - 1, d) - today) / 864e5;
  if (diff < -180) diff += 365; else if (diff > 180) diff -= 365;
  return diff > 0; };
const tierKey = () => state.acct.membership?.tier?.key || 'NONE';

function cardHtml() {
  const a = state.acct, tier = a.membership?.tier;
  return `<button class="mcard tier-${tierKey()}" id="mc" aria-label="${t('tapQr')}">
    <div class="row" style="justify-content:space-between"><span class="w"><img src="${LOGO}" alt="">ELIO ROOM</span><span class="t">${esc((tier ? L(tier, 'name') : t('member')).toUpperCase())}</span></div>
    <div><div class="n">${esc(a.profile.full_name)}</div><div class="id">${esc(a.profile.member_id)}</div></div></button>`;
}

function ladder(m) {
  return `<div class="ladder">${m.tiers.map((r) => {
    const isNext = m.next && m.next.key === r.key, held = m.tier && (m.tier.key === r.key || Number(m.tier.min_spend) > Number(r.min_spend));
    const st = r.passed ? 'ok' : r.missed ? 'missed' : isNext ? 'next' : '';
    const right = r.passed ? t('giftWon', { d: day(r.gift_on, state.lang, { day: 'numeric', month: 'short' }) })
      : r.missed ? t('missed') : r.deadline ? t('until2', { d: day(r.deadline, state.lang) }) : t('within', { m: r.period_months });
    return `<div class="rung ${st}"><span class="dot tier-${esc(r.key)}"></span><div class="grow"><b>${esc(L(r, 'name'))}</b>${held ? ' ✓' : ''} <span class="note">${Number(r.min_spend) > 0 ? money(r.min_spend) : t('firstPay')}</span>
      <div class="note">${esc(t('giftAt', { x: money(r.gift_target), g: money(r.gift_amount) }))}</div></div><span class="rs">${r.passed ? '✓ ' : ''}${esc(right)}</span></div>`;
  }).join('')}</div>`;
}

function goalText(m) {
  if (m.state === 'top') return t('top');
  if (m.state === 'closed') return t('closed');
  const n = m.next; if (!n) return '';
  if (m.state === 'new') return t('bronzeFirst', { t: L(n, 'name') });
  const line = n.kind === 'gift' ? t('toGift', { x: money(n.remaining), g: money(n.gift_amount) })
    : `${t('toNext', { x: money(n.remaining), t: L(n, 'name') })} <span class="note">${esc(t('plusGift', { g: money(n.gift_amount) }))}</span>`;
  return `${line}<span class="note" style="display:block;font-weight:600">${esc(t('byDay', { d: day(n.deadline, state.lang), n: n.days_left }))}</span>`;
}

function viewPending() {
  const a = state.acct, first = a.profile.full_name.split(' ')[0];
  screen.innerHTML = `
    <div class="top"><span class="note">${t('hi')}, ${esc(first)}</span><button class="avatar" id="pfb" aria-label="${t('profile')}">${esc(first[0] || '?')}</button></div>
    ${cardHtml()}<p class="note tap-hint">${t('tapQr')}</p>
    <div class="card"><h3 style="margin:0 0 6px">${t('pendTitle')}</h3><p class="note" style="margin:0">${t('pendSub')}</p></div>
    ${svcStrip()}`;
  $('#mc').onclick = openQr; $('#pfb').onclick = openProfile;
  $$('[data-group]').forEach((b) => (b.onclick = () => { state.tab = 'svc'; state.openGroup = b.dataset.group; renderApp(); }));
}

function viewHome() {
  if (state.acct.verified === false) return viewPending();
  const a = state.acct, m = a.membership, tiers = m.tiers, max = Math.max(1, ...tiers.map((r) => Number(r.gift_target)));
  const pct = Math.min(100, (m.spend / max) * 100);
  const first = a.profile.full_name.split(' ')[0];
  const ap = a.appointments[0];
  screen.innerHTML = `
    <div class="top"><span class="note">${t('hi')}, ${esc(first)}</span><button class="avatar" id="pfb" aria-label="${t('profile')}">${esc(first[0] || '?')}</button></div>
    ${cardHtml()}<p class="note tap-hint">${t('tapQr')}</p>
    ${a.gifts.some((g) => g.kind === 'birthday') ? `<button class="card bday" data-go="gifts"><b>${esc(t(bdayAhead(a.profile.birthday) ? 'bdaySoon' : 'bdayHi', { n: first }))}</b><span class="note">${t('bdaySub')}</span></button>` : ''}
    <div class="card">
      <div class="row" style="justify-content:space-between"><span class="note">${t('spent')}</span><span class="price">${money(m.spend)}</span></div>
      ${m.start ? `<div class="note" style="margin-top:2px">${esc(t('spentSince', { d: day(m.start, state.lang) }))}</div>` : ''}
      <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${m.spend}"><i style="width:${pct}%"></i></div>
      <div class="ticks">${tiers.map((r) => `<span style="left:${(r.gift_target / max) * 100}%">${money(r.gift_target, { noSymbol: true })}</span>`).join('')}</div>
      <p class="goal">${goalText(m)}</p>
      ${ladder(m)}
    </div>
    <div class="card" style="margin-top:12px"><h3>${t('perks')}</h3><p class="note" style="margin:0">${esc(t('perksBody', { m: m.gift_valid_months || 1 }))}</p></div>
    <div class="grid2" style="margin-top:12px">
      <div class="card"><span class="note">${t('credit')}</span><div class="price big-num">${money(a.credit)}</div></div>
      <button class="card" style="border:0;text-align:start" data-go="gifts"><span class="note">${t('gifts')}</span><div class="price big-num">${a.gifts.length}</div></button>
    </div>
    <div class="card" style="margin-top:12px"><h3>${t('next')}</h3>${ap ? apptRow(ap, 'light') : `<p class="note" style="margin:0">${t('none')}</p>`}</div>
    ${svcStrip()}`;
  $('#mc').onclick = openQr; $('#pfb').onclick = openProfile;
  $$('[data-group]').forEach((b) => (b.onclick = () => { state.tab = 'svc'; state.openGroup = b.dataset.group; renderApp(); }));
  $$('[data-go]').forEach((b) => (b.onclick = () => { state.tab = 'gifts'; renderApp(); }));
}

function svcStrip() {
  const groups = (state.catalog?.groups || []).filter((g) => g.categories.length);
  if (!groups.length) return '';
  return `<div class="sec-head"><h3>${t('ourSvc')}</h3><button class="link" data-group="">${t('seeAll')}</button></div>
    <div class="strip">${groups.map((g) => { const a = groupArt(g); return `<button class="tile" data-group="${esc(g.key)}">
      ${a.img ? `<img src="${a.img}" alt="" loading="lazy" decoding="async">` : ''}<span class="tile-txt"><b>${esc(L(g, 'name'))}</b><span>${esc(t('from', { p: money(groupFrom(g)) }))}</span></span></button>`; }).join('')}</div>`;
}

function apptRow(a, cls = '') {
  const p = dayParts(a.starts_at, state.lang);
  return `<div class="li ${cls === 'light' ? 'card light' : ''}" style="${cls === 'light' ? 'padding:12px 14px' : ''}"><div class="d">${esc(p.d)}<small>${esc(p.m)}</small></div>
    <div class="grow"><b>${esc(a.service || '—')}</b><div class="note">${esc(p.w)} · ${esc(p.t)}${a.staff ? ' · ' + esc(a.staff) : ''}</div></div></div>`;
}

function viewAppts() {
  const a = state.acct, wa = state.catalog?.salon?.whatsapp;
  const link = wa ? `https://wa.me/${wa.replace(/\D/g, '')}?text=${encodeURIComponent(t('bookMsg', { id: a.profile.member_id }))}` : null;
  screen.innerHTML = `<h2>${t('appts')}</h2>
    ${link ? `<a class="btn gold block" href="${esc(link)}" target="_blank" rel="noopener" style="margin-bottom:16px">${t('book')}</a>` : ''}
    <h3>${t('upcoming')}</h3><div class="list">${a.appointments.map((x) => apptRow(x)).join('') || `<p class="empty card">${t('none')}</p>`}</div>
    <div class="row" style="justify-content:space-between;margin-top:20px"><h3 style="margin:0">${t('visits')}</h3>${a.visits.length && a.membership ? `<span class="note">${t('total')}: <b>${money(a.membership.spend)}</b></span>` : ''}</div>
    <div class="list" style="margin-top:8px">${a.visits.map((v) =>
      `<div class="li"><div class="grow"><b>${esc(v.refund ? t('refund') + (v.service ? ' · ' + v.service : '') : (v.service || '—'))}</b><div class="note">${esc(day(v.date, state.lang))}</div></div><span class="price"${v.refund ? ' style="color:var(--mute)"' : ''}>${money(v.amount)}</span></div>`).join('') || `<p class="empty card">${t('noVisits')}</p>`}</div>`;
}

// A category whose services are split (laser: Kadın / Erkek) first shows the two choices, then that side's list.
const SEGS = ['kadin', 'erkek'];
function svcBody(c) {
  const price = (s) => s.price_max ? `${money(s.price, { noSymbol: true })} – ${money(s.price_max)}` : money(s.price);
  const rows = (list) => list.map((s) => `<div class="sr"><span class="grow">${esc(L(s, 'name'))}${L(s, 'note') ? ` <span class="note">· ${esc(L(s, 'note'))}</span>` : ''}</span>
    ${s.old_price ? `<s class="note">${money(s.old_price)}</s>` : ''}<span class="price">${price(s)}</span></div>`).join('');
  const segs = SEGS.filter((k) => c.services.some((s) => s.segment === k));
  if (!segs.length) return rows(c.services);
  const pick = state.svcSeg[c.id];
  if (!pick) return `<p class="note seg-ask">${t('segPick')}</p><div class="seg-cards">${segs.map((k) => {
    const list = c.services.filter((s) => s.segment === k);
    return `<button type="button" class="seg-card" data-seg="${k}"><b>${t('seg_' + k)}</b><span class="note">${esc(t('nSvc', { n: list.length }))} · ${esc(t('from', { p: money(Math.min(...list.map((s) => s.price))) }))}</span></button>`;
  }).join('')}</div>${rows(c.services.filter((s) => !s.segment))}`;
  return `<div class="seg-tabs" role="tablist">${segs.map((k) => `<button type="button" role="tab" aria-selected="${k === pick}" class="${k === pick ? 'on' : ''}" data-seg="${k}">${t('seg_' + k)}</button>`).join('')}</div>
    ${rows(c.services.filter((s) => s.segment === pick || !s.segment))}`;
}

function viewServices() {
  const groups = state.catalog?.groups || [];
  screen.innerHTML = `<h2>${t('services')}</h2><p class="note svc-lead">${t('svcLead')}</p>${groups.map((g) => { const a = groupArt(g); return `<section class="svc-group" id="g-${esc(g.key)}">
    <div class="g-banner">${a.img ? `<img src="${a.img}" alt="" loading="lazy" decoding="async">` : ''}
      <div class="g-txt"><span class="g-en" lang="en">${esc(a.title)}</span><h3 class="g-name">${esc(L(g, 'name'))}</h3>
        <span class="note">${esc(t('nCat', { n: g.categories.length }))} · ${esc(t('from', { p: money(groupFrom(g)) }))}</span></div></div>
    ${g.categories.map((c) => {
      const lo = Math.min(...c.services.map((s) => s.price));
      return `<details class="acc" name="svc"><summary><span class="ico-badge">${icon(c.icon)}</span><span class="grow"><b>${esc(L(c, 'name'))}</b><span class="note">${esc(t('nSvc', { n: c.services.length }))} · ${esc(t('from', { p: money(lo) }))}</span></span>
        <svg class="chev" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary>
        <div class="body" data-cat="${c.id}">${svcBody(c)}</div></details>`;
    }).join('')}</section>`; }).join('')}`;
  screen.querySelectorAll('.body[data-cat]').forEach((b) => b.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-seg]'); if (!btn) return;
    const c = groups.flatMap((g) => g.categories).find((x) => String(x.id) === b.dataset.cat);
    state.svcSeg[c.id] = btn.dataset.seg;
    b.innerHTML = svcBody(c);
  }));
  if (state.openGroup) { const el = document.getElementById('g-' + state.openGroup); state.openGroup = null; if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); }
}

function viewGifts() {
  const a = state.acct, r = a.referral || { enabled: true, code: a.referral_code, invited: 0, rewarded: 0 };
  const link = `${location.origin}/?ref=${encodeURIComponent(r.code)}`;
  screen.innerHTML = `<h2>${t('giftsTitle')}</h2>
    <div class="list">${a.gifts.map((g) => `<div class="li"><span class="pill">${esc(t('kind_' + g.kind))}</span><div class="grow"><b>${esc(L(g, 'title'))}</b>${g.expires_on ? `<div class="note">${t('until')}: ${esc(day(g.expires_on, state.lang))}</div>` : ''}</div></div>`).join('') || `<p class="empty card">${t('noGift')}</p>`}</div>
    ${(a.gift_history || []).length ? `<h3 style="margin-top:20px">${t('pastGifts')}</h3><div class="list">${a.gift_history.map((g) => `<div class="li" style="opacity:.75"><span class="pill">${esc(t('kind_' + g.kind))}</span><div class="grow"><b>${esc(L(g, 'title'))}</b><div class="note">${esc(t('g_' + g.state))}${g.at ? ' · ' + esc(day(g.at, state.lang)) : ''}${g.note ? ' · ' + esc(g.note) : ''}</div></div></div>`).join('')}</div>` : ''}
    ${r.enabled ? `<div class="card" style="margin-top:18px"><h3>${t('refTitle')}</h3><p class="note">${esc(t('refSub', { g: L(r, 'gift'), w: L(r, 'welcome') }))}</p>
      <div class="row" style="flex-wrap:nowrap"><div class="grow"><span class="note">${t('refCode')}</span><div style="font-size:20px;font-weight:800;letter-spacing:.06em">${esc(r.code)}</div></div><button class="btn ghost sm" id="cpr">${t('copy')}</button></div>
      <button class="btn gold block" id="shr" style="margin-top:12px">${t('share')}</button>
      ${r.invited ? `<p class="note" style="margin:10px 0 0;text-align:center">${esc(t('refStats', { i: r.invited, r: r.rewarded }))}</p>` : ''}</div>` : ''}`;
  if (!r.enabled) return;
  const msg = t('shareMsg', { l: link });
  $('#cpr').onclick = () => navigator.clipboard?.writeText(link).then(() => toast(t('copied')), () => {});
  $('#shr').onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'ELIO ROOM Club', text: msg }); } catch { /* cancelled */ } return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };
}

// ------------------------------------------------------------------ sheets
function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-inner">${html}</div>`; sheet.hidden = false;
  const close = () => { sheet.hidden = true; sheet.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $$('[data-close]', sheet).forEach((b) => (b.onclick = close));
  return close;
}

async function openQr() {
  openSheet(`${cardHtml()}<div class="qrbox" id="qr"><div class="skeleton" style="width:100%;aspect-ratio:1"></div></div>
    <p style="text-align:center;font-weight:700;margin:0">${t('showQr')}</p><p class="note" style="text-align:center">${esc(state.acct.qr)}</p>
    <button class="btn ghost block" data-close>${t('close')}</button>`);
  $('#qr').innerHTML = await qrSvg(state.acct.qr);
  try { await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
}

function openProfile() {
  const p = state.acct.profile;
  openSheet(`<div class="row" style="justify-content:space-between;margin-bottom:16px"><h2 style="margin:0">${t('profile')}</h2><button class="btn ghost sm" data-close>${t('close')}</button></div>
    <div class="card"><div style="font-size:22px;font-weight:800">${esc(p.full_name)}</div>
      <div class="note">${esc(p.member_id)} · ${esc(prettyPhone(p.phone))}</div>${p.email ? `<div class="note">${esc(p.email)}</div>` : ''}
      <div class="note">${t('since')}: ${esc(day(p.member_since, state.lang))}${p.birthday ? ' · ' + esc(day(p.birthday, state.lang, { day: 'numeric', month: 'long' })) : ''}</div></div>
    <div class="card" style="margin-top:12px"><h3>${t('lang')}</h3><div class="seg" id="lg">
      <button data-l="tr" aria-pressed="${state.lang === 'tr'}">Türkçe</button><button data-l="en" aria-pressed="${state.lang === 'en'}">English</button></div></div>
    <div class="card" style="margin-top:12px"><h3>${t('notif')}</h3><p class="note" style="margin:0 0 10px">${t('remind')}</p>
      <label class="check"><input type="checkbox" id="mk" ${p.marketing_sms ? 'checked' : ''}><span>${t('mktShort')}</span></label></div>
    <div class="card" style="margin-top:12px"><div class="install"><img src="/assets/img/icon-192.png" alt=""><div><b>${t('install')}</b><div class="note">${t('installSub')}</div></div></div></div>
    <details class="card" style="margin-top:12px"><summary class="link"><b>${t('changePw')}</b></summary>
      <form id="cpw" class="stack" style="margin-top:10px" novalidate><input id="c1" type="password" autocomplete="new-password" placeholder="${t('password')}" aria-label="${t('password')}">
        <input id="c2" type="password" autocomplete="new-password" placeholder="${t('password2')}" aria-label="${t('password2')}"><p class="err-text" id="ce"></p><button class="btn sm">${t('save')}</button></form></details>
    <button class="btn ghost block" id="lo" style="margin-top:16px">${t('logout')}</button>`);
  $('#cpw').onsubmit = (e) => { e.preventDefault(); const a = $('#c1').value, b = $('#c2').value;
    if (a.length < 8) { $('#ce').textContent = errorText({ code: 'PASSWORD_WEAK' }, state.lang); return; }
    if (a !== b) { $('#ce').textContent = errorText({ code: 'PASSWORD_MISMATCH' }, state.lang); return; }
    busy($('#cpw .btn'), async () => { try { await api.auth.changePassword(a); $('#cpw').reset(); $('#ce').textContent = ''; toast(t('pwSaved')); } catch (x) { $('#ce').textContent = errorText(x, state.lang); } }); };
  $('#lg').onclick = async (e) => {
    const b = e.target.closest('[data-l]'); if (!b) return;
    state.lang = b.dataset.l; localStorage.setItem('elio-lang', state.lang); document.documentElement.lang = state.lang;
    api.setPreferences({ locale: state.lang }).catch(() => {});
    sheet.hidden = true; renderApp(); openProfile();
  };
  $('#mk').onchange = async (e) => {
    try { await api.setPreferences({ marketing: e.target.checked }); state.acct.profile.marketing_sms = e.target.checked; toast(t('saved')); }
    catch (err) { e.target.checked = !e.target.checked; fail(err); }
  };
  $('#lo').onclick = async () => { await api.auth.signOut(); state.acct = null; state.tab = 'home'; sheet.hidden = true; renderLogin('in'); };
}

// Refresh when the app comes back to the foreground (e.g. after a visit was imported)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.acct?.status === 'ready' && sheet.hidden) loadAccount(); });

boot();
