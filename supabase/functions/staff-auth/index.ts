// staff-auth: account actions that need the service role key.
//   staff_password   {staff_id}             admin/owner gives a staff member a new temporary password
//   customer_create  {customer_id, email}   reception makes an app account for a customer at the salon
//   customer_reset   {customer_id}          reception gives a customer a temporary password
// The caller's own token is used to check permissions (staff_auth_target); the service role is used
// only to create/update the auth user and to record the link (svc_auth_link).
// Every password made here is temporary: the person must choose their own at the next sign-in.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STAFF_DOMAIN = 'staff.elioroom.com';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (code: string, status = 400) => reply({ error: code }, status);

class Coded extends Error { constructor(public code: string) { super(code); } }

// 10 characters from an alphabet without look-alikes (no 0/O, 1/l/I), always with letters and digits
function tempPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ', digits = '23456789', all = letters + digits;
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(10));
    const p = Array.from(b, (x) => all[x % all.length]).join('');
    if (/[2-9]/.test(p) && /[a-zA-Z]/.test(p)) return p;
  }
}

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('METHOD', 405);
  const jwt = req.headers.get('Authorization') ?? '';
  if (!jwt.startsWith('Bearer ')) return fail('NOT_AUTHENTICATED', 401);

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return fail('BAD_REQUEST'); }

  const asCaller = createClient(URL, ANON, { global: { headers: { Authorization: jwt } }, auth: { persistSession: false } });
  const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });

  const target = async (kind: string, id: string) => {
    const { data, error } = await asCaller.rpc('staff_auth_target', { p_kind: kind, p_id: id });
    if (error) throw new Coded(/^[A-Z_]+$/.test(error.message) ? error.message : 'FORBIDDEN');
    return data as { phone?: string; auth_user_id: string | null; email?: string; by: string };
  };
  const link = async (kind: string, id: string, user: string, email: string, by: string) => {
    const { error } = await admin.rpc('svc_auth_link', { p_kind: kind, p_id: id, p_user: user, p_email: email, p_by: by });
    if (error) throw new Coded(/^[A-Z_]+$/.test(error.message) ? error.message : 'SERVER_ERROR');
  };
  const findByEmail = async (email: string) => {
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Coded('SERVER_ERROR');
      const u = data.users.find((x) => (x.email ?? '').toLowerCase() === email);
      if (u) return u;
      if (data.users.length < 1000) return null;
    }
    return null;
  };

  try {
    const password = tempPassword();
    const meta = { must_change_password: true };

    if (body.action === 'staff_password') {
      const t = await target('staff', body.staff_id);
      const email = `${(t.phone ?? '').replace(/\D/g, '')}@${STAFF_DOMAIN}`;
      let uid: string | null = null;
      if (t.auth_user_id) {
        const { data } = await admin.auth.admin.getUserById(t.auth_user_id);
        if (data?.user && (data.user.email ?? '').toLowerCase() === email) uid = data.user.id;
      }
      if (!uid) uid = (await findByEmail(email))?.id ?? null;
      if (uid) {
        const { error } = await admin.auth.admin.updateUserById(uid, { password, user_metadata: { ...meta, staff: true } });
        if (error) throw new Coded('SERVER_ERROR');
      } else {
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { ...meta, staff: true } });
        if (error || !data.user) throw new Coded('SERVER_ERROR');
        uid = data.user.id;
      }
      await link('staff', body.staff_id, uid, email, t.by);
      return reply({ password });
    }

    if (body.action === 'customer_create') {
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!emailOk(email)) throw new Coded('EMAIL_INVALID');
      if (email.endsWith('@' + STAFF_DOMAIN)) throw new Coded('EMAIL_INVALID');
      const t = await target('customer', body.customer_id);
      if (t.auth_user_id) throw new Coded('APP_ALREADY_LINKED');
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta });
      if (error || !data.user) throw new Coded(/already|registered|exists/i.test(error?.message ?? '') ? 'EMAIL_TAKEN' : 'SERVER_ERROR');
      try { await link('customer', body.customer_id, data.user.id, email, t.by); }
      catch (e) { await admin.auth.admin.deleteUser(data.user.id); throw e; }
      return reply({ password, email });
    }

    if (body.action === 'customer_reset') {
      const t = await target('customer', body.customer_id);
      if (!t.auth_user_id) throw new Coded('APP_NOT_LINKED');
      const { error } = await admin.auth.admin.updateUserById(t.auth_user_id, { password, user_metadata: meta });
      if (error) throw new Coded('SERVER_ERROR');
      await link('customer_reset', body.customer_id, t.auth_user_id, t.email ?? '', t.by);
      return reply({ password, email: t.email });
    }

    return fail('BAD_REQUEST');
  } catch (e) {
    const code = e instanceof Coded ? e.code : 'SERVER_ERROR';
    return fail(code, code === 'FORBIDDEN' || code === 'NOT_STAFF' ? 403 : 400);
  }
});
