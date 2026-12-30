// Small "install the app" icon for the customer app.
// Android / desktop Chrome: opens the browser's own install dialog.
// iPhone Safari: shows a short "Share > Add to Home Screen" hint.
// Inside Instagram / Facebook / other in-app browsers: suggests opening in Safari / Chrome.
// Hidden when the app is already running from the home screen.

const ua = navigator.userAgent;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const inApp = /FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|; wv\)/.test(ua);

const TXT = {
  tr: {
    label: 'Uygulamayı yükle',
    ios: 'Ana ekrana eklemek için: alttaki <b>Paylaş</b> __SHARE__ düğmesine, sonra <b>Ana Ekrana Ekle</b>’ye dokunun.',
    inAppIOS: 'Yüklemek için bu sayfayı <b>Safari</b>’de açın (sağ üstteki ••• menüsü).',
    inAppAndroid: 'Yüklemek için bu sayfayı <b>Chrome</b>’da açın (sağ üstteki ⋮ menüsü).',
  },
  en: {
    label: 'Install the app',
    ios: 'To add to your home screen: tap <b>Share</b> __SHARE__ below, then <b>Add to Home Screen</b>.',
    inAppIOS: 'To install, open this page in <b>Safari</b> (the ••• menu at the top).',
    inAppAndroid: 'To install, open this page in <b>Chrome</b> (the ⋮ menu at the top).',
  },
};
const SHARE = '<svg class="ins-share" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
const tx = (k) => { const l = (() => { try { return localStorage.getItem('elio-lang'); } catch { return 'tr'; } })(); return (TXT[l] || TXT.tr)[k].replace('__SHARE__', SHARE); };

let deferred = null;          // Chrome's saved install prompt
let mode = null;              // 'prompt' | 'ios' | 'inAppIOS' | 'inAppAndroid'

if (!standalone) {
  if (inApp) mode = isIOS ? 'inAppIOS' : (isAndroid ? 'inAppAndroid' : null);
  else if (isIOS) mode = 'ios';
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
