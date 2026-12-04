-- Pin search_path on helper functions (Supabase security advisor)
alter function app.now_tr() set search_path = '';
alter function app.today_tr() set search_path = '';
alter function app.fold(text) set search_path = '';
alter function app.norm_phone(text) set search_path = '';
alter function app.rand_code(int) set search_path = '';
alter function app.touch() set search_path = '';
alter function app.tier_json(app.tiers) set search_path = '';
