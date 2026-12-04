// Phone + SMS login shared by the reception and admin panels.
import { $, $$, esc, normPhone, prettyPhone, busy, otpBoxes, toast } from './util.js';
import { errorText } from './errors.js';

export async function requireStaff(api, root, { title, minRole = 'reception' }) {
  const rank = { reception: 1, admin: 2, owner: 3 };
  const session = await api.auth.session();
  if (session) {
    try {
      const me = await api.whoami();
      if (me && rank[me.role] >= rank[minRole]) return me;
      await api.auth.signOut();
      return loginForm(api, root, title, minRole, me ? 'FORBIDDEN' : 'NOT_STAFF');
    } catch (e) {
      await api.auth.signOut();
    }
  }
  return loginForm(api, root, title, minRole);
}

function loginForm(api, root, title, minRole, firstError) {
  const rank = { reception: 1, admin: 2, owner: 3 };
  return new Promise((resolve) => {
    let phone = null, timer;
    const step1 = (err) => {
      root.innerHTML = `<div class="login"><img src="/assets/img/logo.jpg" alt="" class="login-logo"><div class="mark login-mark">ELIO ROOM</div>
        <p class="note" style="text-align:center;margin:0 0 20px">${esc(title)}</p>
        <form id="lf" class="stack" novalidate><div><label for="ph">Cep telefonu</label><div class="tel"><span>+90</span><input id="ph" inputmode="tel" placeholder="5xx xxx xx xx" autocomplete="tel-national"></div>
        <p class="err-text" id="le">${err ? esc(errorText({ code: err })) : ''}</p></div><button class="btn block">Kod gönder</button></form></div>`;
      $('#ph').focus();
      $('#lf').onsubmit = (e) => {
        e.preventDefault();
        const p = normPhone($('#ph').value);
        if (!p) { $('#le').textContent = errorText({ code: 'PHONE_INVALID' }); return; }
        busy($('#lf .btn'), async () => { try { await api.auth.sendCode(p); phone = p; step2(); } catch (x) { $('#le').textContent = errorText(x); } });
      };
    };
    const step2 = () => {
      root.innerHTML = `<div class="login"><img src="/assets/img/logo.jpg" alt="" class="login-logo"><div class="mark login-mark">ELIO ROOM</div>
        <form id="cf" class="stack"><button type="button" class="link" id="chg">← Numarayı değiştir</button>
        <div><b>SMS kodu</b><p class="note" style="margin:2px 0 0">${esc(prettyPhone(phone))} numarasına gönderildi.</p></div>
        <div class="otp" id="otp"></div><p class="err-text" id="ce"></p><button class="btn block" id="vb">Giriş yap</button></form></div>`;
      const submit = (code) => busy($('#vb'), async () => {
        try {
          await api.auth.verify(phone, code);
          const me = await api.whoami();
          if (!me || rank[me.role] < rank[minRole]) { await api.auth.signOut(); return step1(me ? 'FORBIDDEN' : 'NOT_STAFF'); }
          clearInterval(timer); resolve(me);
        } catch (x) { $('#ce').textContent = errorText(x); boxes.clear(); }
      });
      const boxes = otpBoxes($('#otp'), submit);
      $('#cf').onsubmit = (e) => { e.preventDefault(); const c = $$('#otp input').map((b) => b.value).join(''); if (c.length === 6) submit(c); };
      $('#chg').onclick = () => step1();
    };
    step1(firstError);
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
