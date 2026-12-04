# ELIO ROOM Club

Membership app for ELIO ROOM Beauty Gallery (İzmir). Bookings, invoices and SMS reminders stay in **Dr Clinic**;
this app adds what Dr Clinic does not have: membership tiers (Bronze / Silver / Gold), a member card with QR,
credit balance, gifts, and a personal customer panel.

| App | URL path | Who |
|---|---|---|
| Customer app (PWA, installable) | `/` | customers |
| Reception panel | `/resepsiyon/` | staff with role reception, admin or owner |
| Admin panel | `/yonetim/` | admin or owner |

## Architecture

```
web/                      static front end, no build step (Netlify publishes this folder)
  index.html              customer app
  resepsiyon/  yonetim/   staff panels
  assets/js/lib/api.js    the only file that talks to the backend
supabase/migrations/      the whole backend: schema, business logic, API (apply in order)
docs/API.md               API contract — the same calls serve future iOS / Android apps
```

* **All business rules live in the database** (PostgreSQL functions on Supabase). Clients never read or write
  tables; they call RPC functions that check the caller's role. A native app (Capacitor, React Native, Swift,
  Kotlin) uses exactly the same calls — see `docs/API.md`.
* Tables are in the private schema `app`; the API is in `public`. Row Level Security is on everywhere as a second lock.
* Membership tier = total paid in the last N months (default 12), from Dr Clinic invoices. Thresholds, benefits and
  the window are editable in the admin panel; every screen reads the same server function `app.membership()`.
* Login for everyone is phone number + SMS code (Supabase Auth). Staff are recognised by their phone number in `app.staff`.
* Credit is an append-only ledger; undo writes a reversing entry. Every write is in `app.audit_log`.
* Dr Clinic data arrives by importing its Excel/CSV exports in the admin panel. Rows are de-duplicated, so
  importing the same file twice is safe. Payments for phone numbers that are not members yet are kept and linked
  automatically when that person joins.

## Environments

| | |
|---|---|
| Supabase project | `elio-room-club` (`kyomldtpnvzphmhmuqeo`, Frankfurt) |
| Netlify site | `elio-room-club` — deploys automatically from `main` |

The publishable Supabase key in `web/assets/js/config.js` is meant to be public.

## Test phase

* SMS login uses Supabase **test phone numbers** (fixed codes, no SMS sent). Configure in Supabase →
  Authentication → Sign In / Providers → Phone.
* Test staff: `+90 500 000 00 01` (owner) and `+90 500 000 00 02` (reception). Remove before launch:
  `delete from app.staff where phone like '+9050000000%';`
* `web/kvkk.html` is a draft; replace with the official text before launch.

## Before launch

1. Real SMS provider (e.g. Netgsm via Supabase "Send SMS" hook, or Twilio) and İYS registration for campaign SMS.
2. Official KVKK Aydınlatma Metni.
3. Remove test staff; add real staff in the admin panel.
4. Import the full customer list and invoice history from Dr Clinic.
5. Custom domain (e.g. `club.elioroom.com`) in Netlify.
