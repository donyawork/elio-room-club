// Small "install the app" icon for the customer app.
// Android / desktop Chrome: opens the browser's own install dialog.
// iPhone Safari: shows a short "Share > Add to Home Screen" hint.
// Inside Instagram / Facebook / other in-app browsers: one tap opens the page in Chrome (Android)
// or Safari (iPhone, iOS 17+); a short hint is shown as a fallback.
// Hidden when the app is already running from the home screen.

const ua = navigator.userAgent;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const inApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|LinkedInApp|Pinterest|Twitter|; wv\)/.test(ua);
const fromIntent = new URLSearchParams(location.search).has('install');

const TXT = {
  tr: {
    label: 'Uygulamayı yükle',
    ios: 'Ana ekrana eklemek için: alttaki <b>Paylaş</b> __SHARE__ düğmesine, sonra <b>Ana Ekrana Ekle</b>’ye dokunun.',
    inAppIOS: 'Safari açılmadıysa: sağ üstteki <b>•••</b> menüsünden <b>Safari’de Aç</b>’ı seçin, sonra bu simgeye tekrar dokunun.',
    inAppAndroid: 'Chrome açılmadıysa: sağ üstteki <b>⋮</b> menüsünden <b>Chrome’da aç</b>’ı seçin, sonra bu simgeye tekrar dokunun.',
    android: 'Yüklemek için: sağ üstteki <b>⋮</b> menüsünden <b>Uygulamayı yükle</b> veya <b>Ana ekrana ekle</b>’ye dokunun.',
  },
  en: {
    label: 'Install the app',
    ios: 'To add to your home screen: tap <b>Share</b> __SHARE__ below, then <b>Add to Home Screen</b>.',
    inAppIOS: 'If Safari didn’t open: choose <b>Open in Safari</b> from the <b>•••</b> menu at the top, then tap this icon again.',
    inAppAndroid: 'If Chrome didn’t open: choose <b>Open in Chrome</b> from the <b>⋮</b> menu at the top, then tap this icon again.',
    android: 'To install: tap the <b>⋮</b> menu at the top, then <b>Install app</b> or <b>Add to Home screen</b>.',
  },
};
const SHARE = '<svg class="ins-share" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
const tx = (k) => { const l = (() => { try { return localStorage.getItem('elio-lang'); } catch { return 'tr'; } })(); return (TXT[l] || TXT.tr)[k].replace('__SHARE__', SHARE); };

let deferred = null;          // Chrome's saved install prompt
let mode = null;              // 'prompt' | 'ios' | 'android' | 'inAppIOS' | 'inAppAndroid'

if (!standalone) {
  if (inApp) mode = isIOS ? 'inAppIOS' : (isAndroid ? 'inAppAndroid' : null);
  else if (isIOS) mode = 'ios';
  else if (isAndroid) mode = 'android';   // replaced by 'prompt' as soon as Chrome offers its install dialog
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; mode = 'prompt'; place(); });
  addEventListener('appinstalled', () => { deferred = null; mode = null; remove(); });
}

const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10"/><path d="m7.5 9.5 4.5 4.5 4.5-4.5"/><path d="M5 17v2a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2"/></svg>';

function remove() { document.querySelectorAll('.ins-btn, .ins-tip').forEach((n) => n.remove()); }

function closeTip() { document.querySelector('.ins-tip')?.remove(); }

function openTip(btn) {
  if (document.querySelector('.ins-tip')) return closeTip();
  const tip = document.createElement('div');
  tip.className = 'ins-tip';
  tip.setAttribute('role', 'status');
  tip.innerHTML = tx(mode);
  btn.closest('.ins-wrap').appendChild(tip);
  setTimeout(() => addEventListener('click', closeTip, { once: true }), 0);
}

async function onClick(e) {
  e.stopPropagation();
  if (mode === 'prompt' && deferred) {
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === 'accepted') { deferred = null; mode = null; remove(); }
  } else if (mode === 'inAppAndroid') {
    openTip(e.currentTarget);
    // Opens this page in Chrome; if Chrome is missing, the system falls back to the same address.
    const u = new URL(location.href); u.searchParams.set('install', '1');
    location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u.href)};end`;
  } else if (mode === 'inAppIOS') {
    openTip(e.currentTarget);
    const u = new URL(location.href); u.searchParams.set('install', '1');
    location.href = 'x-safari-' + u.href;   // iOS 17+: opens the page in Safari
  } else openTip(e.currentTarget);
}

// Put the icon in the screen's header: next to the profile button, or in the top corner of the sign-in screen.
function place() {
  if (!mode) return;
  const screen = document.getElementById('screen');
  if (!screen || screen.querySelector('.ins-btn')) return;
  const host = screen.querySelector('.top') || screen.querySelector('.auth-head');
  if (!host) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ins-btn';
  btn.title = tx('label');
  btn.setAttribute('aria-label', tx('label'));
  btn.innerHTML = ICON;
  btn.onclick = onClick;
  if (fromIntent) btn.classList.add('ins-pulse');
  const box = document.createElement('span');
  box.className = 'ins-wrap';
  box.appendChild(btn);
  if (host.classList.contains('top')) {
    const av = host.querySelector('#pfb');
    let wrap = host.querySelector('.top-r');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'top-r'; av ? av.before(wrap) : host.appendChild(wrap); if (av) wrap.appendChild(av); }
    wrap.prepend(box);
  } else {
    host.classList.add('ins-host');
    host.appendChild(box);
  }
}

if (!standalone) {
  const screen = document.getElementById('screen');
  if (screen) new MutationObserver(place).observe(screen, { childList: true });
  place();
}
