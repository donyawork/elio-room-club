// Phone + password login shared by the reception and admin panels (no SMS).
// The administrator gives each person a temporary password; they choose their own at the first sign-in.
import { $, esc, normPhone, busy, toast } from './util.js';
import { errorText } from './errors.js';

const RANK = { reception: 1, admin: 2, owner: 3 };

export async function requireStaff(api, root, { title, minRole = 'reception' }) {
  const session = await api.auth.session();
  if (session) {
    try {
      const me = await api.whoami();
      if (me && RANK[me.role] >= RANK[minRole]) {
        if (session.user?.user_metadata?.must_change_password) await newPassword(api, root);
        return me;
      }
      await api.auth.signOut();
      return loginForm(api, root, title, minRole, me ? 'FORBIDDEN' : 'NOT_STAFF');
    } catch (e) {
      await api.auth.signOut();
    }
  }
  return loginForm(api, root, title, minRole);
}

const head = (title) => `<img src="/assets/img/logo.jpg" alt="" class="login-logo"><div class="mark login-mark">ELIO ROOM</div>
  <p class="note" style="text-align:center;margin:0 0 20px">${esc(title)}</p>`;

function loginForm(api, root, title, minRole, firstError) {
  return new Promise((resolve) => {
    root.innerHTML = `<div class="login">${head(title)}
      <form id="lf" class="stack" novalidate>
        <div><label for="ph">Cep telefonu</label><div class="tel"><span>+90</span><input id="ph" inputmode="tel" placeholder="5xx xxx xx xx" autocomplete="username"></div></div>
        <div><label for="pw">Şifre</label><input id="pw" type="password" autocomplete="current-password"></div>
        <p class="err-text" id="le">${firstError ? esc(errorText({ code: firstError })) : ''}</p>
        <button class="btn block">Giriş yap</button>
        <p class="note" style="margin:0;text-align:center">Şifrenizi unuttuysanız yöneticiden yeni geçici şifre isteyin.</p></form></div>`;
    $('#ph').focus();
    $('#lf').onsubmit = (e) => {
      e.preventDefault();
      const p = normPhone($('#ph').value), pw = $('#pw').value;
      if (!p) { $('#le').textContent = errorText({ code: 'PHONE_INVALID' }); return; }
      if (!pw) { $('#le').textContent = errorText({ code: 'STAFF_LOGIN_INVALID' }); return; }
      busy($('#lf .btn'), async () => {
        try {
          await api.auth.staffSignIn(p, pw);
          const me = await api.whoami();
          if (!me || RANK[me.role] < RANK[minRole]) { await api.auth.signOut(); $('#le').textContent = errorText({ code: me ? 'FORBIDDEN' : 'NOT_STAFF' }); return; }
          const u = await api.auth.user();
          if (u?.user_metadata?.must_change_password) await newPassword(api, root);
          resolve(me);
        } catch (x) { $('#le').textContent = errorText(x); }
      });
    };
  });
}

// First sign-in with a temporary password: choose your own
export function newPassword(api, root) {
  return new Promise((resolve) => {
    root.innerHTML = `<div class="login">${head('Kendi şifrenizi belirleyin')}
      <form id="nf" class="stack" novalidate>
        <p class="note" style="margin:0">Geçici şifreyle giriş yaptınız. Devam etmek için sadece sizin bildiğiniz yeni bir şifre seçin (en az 8 karakter).</p>
        <div><label for="n1">Yeni şifre</label><input id="n1" type="password" autocomplete="new-password" minlength="8"></div>
        <div><label for="n2">Yeni şifre (tekrar)</label><input id="n2" type="password" autocomplete="new-password" minlength="8"></div>
        <p class="err-text" id="ne"></p><button class="btn block">Kaydet ve devam et</button></form></div>`;
    $('#n1').focus();
    $('#nf').onsubmit = (e) => {
      e.preventDefault();
      const a = $('#n1').value, b = $('#n2').value;
      if (a.length < 8) { $('#ne').textContent = errorText({ code: 'PASSWORD_WEAK' }); return; }
      if (a !== b) { $('#ne').textContent = errorText({ code: 'PASSWORD_MISMATCH' }); return; }
      busy($('#nf .btn'), async () => { try { await api.auth.changePassword(a); toast('Şifreniz kaydedildi'); resolve(); } catch (x) { $('#ne').textContent = errorText(x); } });
    };
  });
}

export function staffHeader(me, api, label) {
  const roleName = { owner: 'Sahip', admin: 'Yönetici', reception: 'Resepsiyon' }[me.role];
  return `<header class="bar"><div class="row"><img src="/assets/img/logo.jpg" alt="" class="bar-logo"><span class="mark bar-mark">ELIO ROOM</span><span class="note">${esc(label)}</span></div>
    <div class="row"><span class="note">${esc(me.full_name)} · ${roleName}</span><button class="btn ghost sm" id="logout">Çıkış</button></div></header>`;
}
export function bindLogout(api) {
  const b = document.getElementById('logout');
  if (b) b.onclick = async () => { await api.auth.signOut(); location.reload(); };
}
export { toast };
