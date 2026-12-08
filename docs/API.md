# ELIO ROOM Club — API

Every call is a PostgREST RPC: `POST https://<project>.supabase.co/rest/v1/rpc/<function>` with headers
`apikey: <publishable key>` and `Authorization: Bearer <user access token>`, body = JSON of the parameters.
With supabase-js: `supabase.rpc('<function>', { ...params })`. Responses are JSON; errors come back with a
short code in `message` (table at the end).

Authentication: phone OTP via Supabase Auth (`signInWithOtp({ phone })`, `verifyOtp({ phone, token, type: 'sms' })`).
Phone numbers are E.164 (`+905XXXXXXXXX`).

## Public
| Function | Params | Returns |
|---|---|---|
| `club_catalog` | — | `{groups:[{key,name_tr,name_en,categories:[{id,name_*,services:[{id,name_*,note_*,price,price_max,old_price}]}]}], tiers:[…], salon:{name,whatsapp,window_months}}` |

## Customer (signed in)
| Function | Params | Returns |
|---|---|---|
| `my_account` | — | `{status:'ready'\|'needs_profile'\|'needs_consent', profile, membership, credit, qr, gifts, appointments, visits, referral_code}`. On first login the profile with the same verified phone is claimed automatically. |
| `complete_registration` | `p_full_name, p_birthday, p_kvkk (must be true), p_marketing` | same as `my_account` |
| `update_my_preferences` | `p_locale ('tr'\|'en'), p_marketing` | `{ok}` |

`membership` = `{spend, window_months, tier:{key,name_*,min_spend,discount_percent,benefit_*}\|null, next:{…, remaining}\|null, tiers:[…]}`

## Staff (reception, admin, owner)
| Function | Params | Notes |
|---|---|---|
| `staff_whoami` | — | `{id, full_name, role}` or null; links the staff row by verified phone |
| `staff_search` | `p_q` | QR token, card code, member id (ER100123), last ≥4 phone digits, or name (Turkish-insensitive) |
| `staff_customer` | `p_customer` | full profile for the counter |
| `staff_create_customer` | `p_full_name, p_phone, p_birthday?` | returns existing profile if the phone exists |
| `staff_credit_use` | `p_customer, p_amount, p_op_id (uuid), p_note?` | idempotent on `p_op_id`; never below zero |
| `staff_credit_load` | `p_customer, p_credit, p_paid, p_op_id, p_note?` | |
| `staff_credit_reverse` | `p_entry` | reception: own entries within 24 h |
| `staff_gift_use` / `staff_gift_undo` | `p_gift` | undo within 24 h |
| `staff_card_assign` | `p_customer, p_code` | retires the member's previous card |
| `staff_card_revoke` | `p_code` | lost card |

## Admin (admin, owner)
`admin_dashboard`, `admin_customers(p_q, p_limit, p_offset)`, `admin_import(p_kind 'payments'|'appointments'|'customers', p_rows, p_filename)`,
`admin_undo_import(p_import)`, `admin_get_settings`, `admin_save_settings(p)`, `admin_save_service(p)`, `admin_generate_cards(p_count)`,
`admin_cards(p_batch)`, `admin_issue_gift(p_customer, p_title_tr, p_title_en, p_expires, p_kind)`, `admin_staff_list`,
`admin_staff_save(p_phone, p_full_name, p_role, p_active)` (only owners manage admin/owner roles).

Import row shapes: payments `{date:'YYYY-MM-DD', phone, service, amount, ref?}` · appointments `{datetime:'YYYY-MM-DDTHH:MM' (Istanbul), phone, service, staff, status}` · customers `{name, phone, birthday?}`.

## Error codes
`NOT_AUTHENTICATED, NOT_STAFF, FORBIDDEN, ACCOUNT_BLOCKED, NOT_A_MEMBER, KVKK_REQUIRED, NAME_REQUIRED, BIRTHDAY_INVALID,
PHONE_INVALID, CUSTOMER_NOT_FOUND, AMOUNT_INVALID, PAID_INVALID, INSUFFICIENT_CREDIT, ENTRY_NOT_FOUND, ALREADY_REVERSED,
GIFT_NOT_AVAILABLE, GIFT_NOT_UNDOABLE, CARD_NOT_FOUND, CARD_IN_USE, CARD_REVOKED, IMPORT_NOT_UNDOABLE,
TIER_THRESHOLDS_DUPLICATE, TITLE_REQUIRED, COUNT_INVALID, CANNOT_CHANGE_SELF, ROLE_INVALID, SERVICE_NOT_FOUND`
(translations: `web/assets/js/lib/errors.js`).

## Added 2026-12-05: birthday gifts, refer-a-friend, reports

| RPC | Who | Notes |
|---|---|---|
| `complete_registration(p_full_name, p_birthday, p_kvkk, p_marketing, p_ref)` | customer | `p_ref` = inviter's member ID (e.g. `ER100123`). Error `REFERRAL_INVALID`. The 4-argument form still works. |
| `referral_lookup(p_code)` | anyone | `{valid, first_name, welcome_tr, welcome_en}` for the sign-up screen. |
| `my_account()` | customer | now also returns `referral: {enabled, code, invited, rewarded, gift_*, welcome_*}`; issues the birthday gift when due. |
| `staff_customer(id)` | staff | now also returns `profile.referred_by` and `referrals` (count). |
| `admin_reports(p_months)` | admin | monthly revenue/visits/new members/app joins/credit, member health, tiers, top services, gifts, referrals. |
| `admin_dashboard()` | admin | also runs the daily birthday sweep, settles referrals, returns `birthdays` (next 14 days). |

Rules: a birthday gift is issued once per year, `birthday_days_before` days early and valid `birthday_valid_days` after the birthday.
A referral counts only for a brand-new profile with no earlier payments; both sides get a gift once the friend's imported spend reaches `referral_min_spend`.
Invite links: `https://<site>/?ref=ER100123`.

## Added 2026-12-08 — service segments
- `app.services.segment` — `'kadin' | 'erkek' | null`. A category whose services carry segments (Lazer Epilasyon) is shown to customers as a Kadın / Erkek choice first; services with no segment show for both.
- `club_catalog` returns `segment` on every service; `admin_save_service` accepts `segment` (`''` clears it; anything else → `SEGMENT_INVALID`).
