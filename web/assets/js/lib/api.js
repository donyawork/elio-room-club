// Thin client for the ELIO ROOM Club API. All business rules live in the database
// (see supabase/migrations); this file only calls them. A native app calls the same RPCs.
import { SUPABASE_URL, SUPABASE_KEY, LIB } from '../config.js';

const { createClient } = await import(LIB.supabase);

export class ApiError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}

// Each app keeps its own session so a staff login never mixes with a customer login.
export function connect(app) {
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey: `elio-${app}`, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  async function rpc(name, args = {}) {
    const { data, error } = await sb.rpc(name, args);
    if (error) {
      const code = /^[A-Z_]+$/.test(error.message) ? error.message : (error.code === 'PGRST301' ? 'SESSION_EXPIRED' : 'SERVER_ERROR');
      throw new ApiError(code, error.message);
    }
    return data;
  }

  const auth = {
    session: async () => (await sb.auth.getSession()).data.session,
    onChange: (fn) => sb.auth.onAuthStateChange((_e, s) => fn(s)),
    user: async () => (await sb.auth.getSession()).data.session?.user ?? null,
    signIn: async (email, password) => {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new ApiError(error.status === 429 ? 'TOO_MANY_REQUESTS' : 'LOGIN_INVALID', error.message);
    },
    // Staff sign in with their phone; the account behind it is <digits>@staff.elioroom.com
    staffSignIn: async (phone, password) => {
      const { error } = await sb.auth.signInWithPassword({ email: `${phone.replace(/\D/g, '')}@staff.elioroom.com`, password });
      if (error) throw new ApiError(error.status === 429 ? 'TOO_MANY_REQUESTS' : 'STAFF_LOGIN_INVALID', error.message);
    },
    signUp: async (email, password) => {
      const { data, error } = await sb.auth.signUp({ email: email.trim().toLowerCase(), password });
      if (error) {
        const m = error.message || '';
        throw new ApiError(/registered|exists/i.test(m) ? 'EMAIL_TAKEN' : /password/i.test(m) ? 'PASSWORD_WEAK' : /email/i.test(m) ? 'EMAIL_INVALID' : error.status === 429 ? 'TOO_MANY_REQUESTS' : 'SERVER_ERROR', m);
      }
      // with e-mail confirmation on, no session comes back (and Supabase hides "already registered")
      if (!data.session) throw new ApiError(data.user?.identities?.length === 0 ? 'EMAIL_TAKEN' : 'EMAIL_CONFIRM_ON');
    },
    changePassword: async (password) => {
      const { error } = await sb.auth.updateUser({ password, data: { must_change_password: false } });
      if (error) throw new ApiError(/different|same/i.test(error.message) ? 'PASSWORD_SAME' : /password/i.test(error.message) ? 'PASSWORD_WEAK' : 'SERVER_ERROR', error.message);
    },
    signOut: () => sb.auth.signOut(),
  };

  // Account actions that need the server (staff-auth edge function)
  async function fn(action, body) {
    const { data, error } = await sb.functions.invoke('staff-auth', { body: { action, ...body } });
    if (error) {
      let code = 'SERVER_ERROR';
      try { const j = await error.context.json(); if (/^[A-Z_]+$/.test(j.error)) code = j.error; } catch { /* keep SERVER_ERROR */ }
      throw new ApiError(code, error.message);
    }
    return data;
  }

  return {
    auth,
    // public
    catalog: () => rpc('club_catalog'),
    // customer
    myAccount: () => rpc('my_account'),
    register: (p) => rpc('complete_registration', { p_full_name: p.name ?? null, p_phone: p.phone ?? null, p_birthday: p.birthday || null, p_kvkk: !!p.kvkk, p_marketing: !!p.marketing, p_ref: p.ref || null }),
    referralLookup: (code) => rpc('referral_lookup', { p_code: code }),
    setPreferences: (p) => rpc('update_my_preferences', { p_locale: p.locale ?? null, p_marketing: p.marketing ?? null }),
    // staff
    whoami: () => rpc('staff_whoami'),
    search: (q) => rpc('staff_search', { p_q: q }),
    customer: (id) => rpc('staff_customer', { p_customer: id }),
    createCustomer: (name, phone, birthday) => rpc('staff_create_customer', { p_full_name: name, p_phone: phone, p_birthday: birthday || null }),
    useCredit: (id, amount, note) => rpc('staff_credit_use', { p_customer: id, p_amount: amount, p_op_id: crypto.randomUUID(), p_note: note || null }),
    loadCredit: (id, credit, paid, note) => rpc('staff_credit_load', { p_customer: id, p_credit: credit, p_paid: paid ?? null, p_op_id: crypto.randomUUID(), p_note: note || null }),
    reverseCredit: (entryId) => rpc('staff_credit_reverse', { p_entry: entryId }),
    useGift: (id) => rpc('staff_gift_use', { p_gift: id }),
    undoGift: (id) => rpc('staff_gift_undo', { p_gift: id }),
    useGiftService: (id, note) => rpc('staff_gift_use_service', { p_gift: id, p_note: note }),
    giftLookup: (code) => rpc('staff_gift_lookup', { p_code: code }),
    giftSell: (code, amount, holder, register) => rpc('staff_gift_sell', { p_code: code, p_amount: amount, p_op_id: crypto.randomUUID(), p_holder: holder || null, p_register: !!register }),
    giftUse: (code, amount, user, phone) => rpc('staff_gift_use', { p_code: code, p_amount: amount, p_op_id: crypto.randomUUID(), p_note: null, p_user_name: user || null, p_user_phone: phone || null }),
    giftPackCreate: (o) => rpc('staff_gift_pack_create', { p_main: o.main, p_friends: o.friends, p_owner_name: o.name, p_owner_phone: o.phone || null, p_event: o.event || null, p_main_amount: o.mainAmount, p_friend_amount: o.friendAmount, p_last_day: o.lastDay || null }),
    appVerify: (id) => rpc('staff_app_verify', { p_customer: id }),
    phoneAdd: (id, phone) => rpc('staff_phone_add', { p_customer: id, p_phone: phone }),
    phoneRemove: (id, phone) => rpc('staff_phone_remove', { p_customer: id, p_phone: phone }),
    merge: (fromId, intoId) => rpc('staff_merge', { p_from: fromId, p_into: intoId }),
    appUnlink: (id) => rpc('staff_app_unlink', { p_customer: id }),
    appCreate: (id, email) => fn('customer_create', { customer_id: id, email }),
    appTempPassword: (id) => fn('customer_reset', { customer_id: id }),
    staffPassword: (id) => fn('staff_password', { staff_id: id }),
    setManualTier: (id, tier, until, note) => rpc('staff_set_manual_tier', { p_customer: id, p_tier: tier, p_until: until, p_note: note }),
    giftPackLink: (codes) => rpc('staff_gift_pack_link', { p_codes: codes }),
    giftPackUnlink: (code) => rpc('staff_gift_pack_unlink', { p_code: code }),
    giftSetHolder: (code, holder) => rpc('staff_gift_set_holder', { p_code: code, p_holder: holder }),
    giftRedeem: (code, amount, note) => rpc('staff_gift_redeem', { p_code: code, p_amount: amount, p_op_id: crypto.randomUUID(), p_note: note || null }),
    assignCard: (id, code) => rpc('staff_card_assign', { p_customer: id, p_code: code }),
    revokeCard: (code) => rpc('staff_card_revoke', { p_code: code }),
    // admin
    dashboard: () => rpc('admin_dashboard'),
    reports: (months = 12) => rpc('admin_reports', { p_months: months }),
    customers: (q, limit = 50, offset = 0) => rpc('admin_customers', { p_q: q || null, p_limit: limit, p_offset: offset }),
    importRows: (kind, rows, filename) => rpc('admin_import', { p_kind: kind, p_rows: rows, p_filename: filename || null }),
    undoImport: (id) => rpc('admin_undo_import', { p_import: id }),
    getSettings: () => rpc('admin_get_settings'),
    saveSettings: (p) => rpc('admin_save_settings', { p }),
    saveService: (p) => rpc('admin_save_service', { p }),
    setCategoryIcon: (id, key) => rpc('admin_set_category_icon', { p_category: id, p_icon: key }),
    generateCards: (n) => rpc('admin_generate_cards', { p_count: n }),
    cards: (batch) => rpc('admin_cards', { p_batch: batch ?? null }),
    issueGift: (id, tr, en, expires, kind) => rpc('admin_issue_gift', { p_customer: id, p_title_tr: tr, p_title_en: en || null, p_expires: expires || null, p_kind: kind || 'manual' }),
    giftOverview: (filter, q) => rpc('admin_gift_overview', { p_filter: filter || 'all', p_q: q || null }),
    giftRegister: (codes, batch) => rpc('admin_gift_register', { p_codes: codes, p_batch: batch || null }),
    giftGenerate: (n, batch) => rpc('admin_gift_generate', { p_count: n, p_batch: batch || null }),
    giftPacks: (event) => rpc('admin_gift_packs', { p_event: event || null }),
    giftReverse: (tx) => rpc('admin_gift_reverse', { p_tx: tx }),
    giftValidity: (months) => rpc('admin_gift_set_validity', { p_months: months }),
    staffList: () => rpc('admin_staff_list'),
    saveStaff: (phone, name, role, active) => rpc('admin_staff_save', { p_phone: phone, p_full_name: name, p_role: role, p_active: active }),
  };
}
