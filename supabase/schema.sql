-- Woopay — Supabase schema
-- Run once in Supabase → SQL Editor → New query → paste everything → Run.
-- Safe to run again at any time: data is kept; new columns, functions and rules are added or updated.

-- ───────────────────────── safe re-run ─────────────────────────
-- Keeps every table and its data. Functions, triggers and policies are rebuilt from scratch.
drop trigger if exists on_auth_user_created on auth.users;
do $$ declare r record; begin
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' loop
    execute 'drop function if exists ' || r.f || ' cascade';
  end loop;
end $$;

-- ───────────────────────── platform settings (one row) ─────────────────────────
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.app_settings (data) values ('{
  "min_dep": 10, "dep_fee_pct": 1,
  "min_wd": 20, "wd_fee": 1, "wd_fee_pct": 0, "bank_min_wd": 100, "bank_wd_fee": 15, "wd_day": 20000,
  "maint": false, "reg": true, "capt": true, "kyc_req": false, "staff_2fa": false, "sess": 30, "auto_wd": 0, "ipw": ""
}') on conflict (id) do nothing;
alter table public.app_settings enable row level security;
drop policy if exists "everyone reads settings" on public.app_settings;
create policy "everyone reads settings" on public.app_settings for select using (true);

create function public.setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select data -> k from app_settings where id = 1
$$;

-- emails a super admin invited; they may sign up even while public registration is closed
create table if not exists public.staff_invites (email text primary key, created_at timestamptz not null default now());
alter table public.staff_invites enable row level security;

-- ───────────────────────── profiles ─────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text unique not null,
  name        text,
  role        text not null default 'customer' check (role in ('customer','super','fin','comp','sup')),
  status      text not null default 'active'   check (status in ('active','frozen','disabled')),
  kyc         text not null default 'none'     check (kyc in ('none','pending','verified','rejected')),
  kyc_note    text,
  kyc_doc     jsonb not null default '{}'::jsonb,     -- what the customer submitted (paths in the private 'kyc' bucket)
  balance     numeric(14,2) not null default 0 check (balance >= 0),
  card_funds  numeric(14,2) not null default 0 check (card_funds >= 0), -- money moved onto the customer's cards
  card_flags  jsonb not null default '{}'::jsonb,   -- admin freezes / terminations, by card id
  must_change_pw boolean not null default false,
  app_state   jsonb not null default '{}'::jsonb,   -- cards, orders… saved by the customer app
  created_at  timestamptz not null default now(),
  last_seen   timestamptz
);

-- columns added after the first version
alter table public.profiles add column if not exists card_funds numeric(14,2) not null default 0;
alter table public.profiles add column if not exists card_flags jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists kyc_doc jsonb not null default '{}'::jsonb;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((public.setting('reg'))::boolean, true)
     and not exists (select 1 from public.staff_invites i where i.email = lower(new.email)) then
    raise exception 'Registration is closed';
  end if;
  delete from public.staff_invites where email = lower(new.email);
  insert into public.profiles (id, email, name)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
-- accounts that already signed up before this script ran
insert into public.profiles (id, email, name)
  select id, lower(email), coalesce(raw_user_meta_data->>'name', split_part(email,'@',1)) from auth.users
  on conflict (id) do nothing;

-- helpers
-- staff who turned on 2FA must be signed in with it (aal2); when "staff_2fa" is on, every staff member must
create function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select case
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
      then coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    else not coalesce((public.setting('staff_2fa'))::boolean, false) end
$$;
-- caller's IP as seen by Supabase (Cloudflare / proxy headers first)
create function public.client_ip() returns text
language plpgsql stable security definer set search_path = public as $$
declare h json; ip text;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then return null; end;
  if h is null then return null; end if;
  ip := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', split_part(coalesce(h->>'x-forwarded-for',''), ',', 1));
  ip := nullif(trim(ip), '');
  return ip;
end $$;
-- staff IP allow-list ("ipw" setting: one IP or CIDR per line). Empty list = allow all.
create function public.ip_ok() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare lst text := coalesce(setting('ipw') #>> '{}', ''); ip inet; e text;
begin
  if trim(lst) = '' then return true; end if;
  begin ip := client_ip()::inet; exception when others then return false; end;
  if ip is null then return false; end if;
  for e in select x from regexp_split_to_table(lst, '[\s,;]+') x where x <> '' loop
    begin if ip <<= e::cidr then return true; end if; exception when others then null; end;
  end loop;
  return false;
end $$;
create function public.my_ip() returns text language sql stable security definer set search_path = public as $$ select client_ip() $$;
create function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select case when role = 'customer' or (public.mfa_ok() and public.ip_ok()) then role else 'customer' end
    from profiles where id = auth.uid() and status = 'active'
$$;
-- customers who turned on 2FA must be signed in with it before moving money
create function public.require_mfa() returns void
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
     and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Enter your 2FA code to continue';
  end if;
end $$;
create function public.is_active_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role(), 'customer') <> 'customer'
$$;
-- fixed permission map (mirrors the admin console roles)
create function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select case my_role()
    when 'super' then true
    when 'fin'   then p in ('users.view','funds','cards')
    when 'comp'  then p in ('users.view','users.edit','kyc','risk','cards')
    when 'sup'   then p in ('users.view','support','broadcast')
    else false end
$$;

alter table public.profiles enable row level security;
drop policy if exists "own or staff can read" on public.profiles;
create policy "own or staff can read" on public.profiles for select
  using (id = auth.uid() or public.has_perm('users.view'));
drop policy if exists "own row update" on public.profiles;
create policy "own row update" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
-- customers may only touch these columns directly; everything else goes through functions
revoke update on public.profiles from authenticated, anon;
grant update (name, last_seen, app_state) on public.profiles to authenticated;

-- ───────────────────────── audit log ─────────────────────────
create table if not exists public.audit_log (
  id bigserial primary key,
  actor uuid references public.profiles(id) on delete set null,
  actor_email text,
  action text not null,
  target text,
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
drop policy if exists "super reads audit" on public.audit_log;
create policy "super reads audit" on public.audit_log for select using (public.my_role() = 'super');

create function public.log_action(a text, tgt text) returns void
language sql security definer set search_path = public as $$
  insert into audit_log(actor, actor_email, action, target)
  values (auth.uid(), (select email from profiles where id = auth.uid()), a, tgt)
$$;

-- ───────────────────────── customer functions ─────────────────────────
create function public.submit_kyc(doc jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare f text; uid text := auth.uid()::text;
begin
  if coalesce(trim(doc->>'name'),'') = '' or coalesce(trim(doc->>'number'),'') = '' then raise exception 'Name and document number are required'; end if;
  if doc->'files'->>'front' is null or doc->'files'->>'selfie' is null then raise exception 'Document photo and selfie are required'; end if;
  for f in select value from jsonb_each_text(doc->'files') loop
    if split_part(f, '/', 1) <> uid then raise exception 'Bad file path'; end if;
  end loop;
  update profiles set kyc = 'pending', kyc_note = null,
    kyc_doc = jsonb_build_object(
      'type', left(doc->>'type', 20), 'name', left(doc->>'name', 120), 'number', left(doc->>'number', 40),
      'dob', left(doc->>'dob', 10), 'country', left(doc->>'country', 2), 'files', doc->'files', 'submitted_at', now())
   where id = auth.uid() and kyc in ('none','rejected');
  if not found then raise exception 'Verification already submitted'; end if;
end $$;

-- every sign-in is recorded; staff sign-ins also appear in the audit log
create table if not exists public.login_log (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  ua text,
  created_at timestamptz not null default now()
);
alter table public.login_log enable row level security;
drop policy if exists "own or super reads logins" on public.login_log;
create policy "own or super reads logins" on public.login_log for select using (user_id = auth.uid() or public.my_role() = 'super');
create function public.log_login(ua text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into login_log(user_id, ua) values (auth.uid(), left(ua, 200));
  update profiles set last_seen = now() where id = auth.uid();
  if (select role from profiles where id = auth.uid()) <> 'customer' then perform log_action('a_login', left(ua, 80)); end if;
end $$;

create function public.clear_must_change() returns void
language sql security definer set search_path = public as $$
  update profiles set must_change_pw = false where id = auth.uid()
$$;

-- money moving between the main wallet and the customer's cards.
-- delta < 0: wallet → cards (card top-up, card fees); delta > 0: cards → wallet (refund, card closed)
create function public.card_transfer(delta numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare nb numeric;
begin
  perform require_mfa();
  if delta is null or delta = 0 then select balance into nb from profiles where id = auth.uid(); return nb; end if;
  update profiles set balance = balance + delta, card_funds = card_funds - delta
   where id = auth.uid() and status = 'active' and balance + delta >= 0 and card_funds - delta >= 0
   returning balance into nb;
  if nb is null then raise exception 'Insufficient balance'; end if;
  return nb;
end $$;

-- card fees / top-ups paid from the main wallet
create function public.spend_balance(amt numeric, memo text) returns numeric
language plpgsql security definer set search_path = public as $$
declare nb numeric;
begin
  perform require_mfa();
  if amt is null or amt <= 0 then raise exception 'Invalid amount'; end if;
  update profiles set balance = balance - amt
   where id = auth.uid() and status = 'active' and balance >= amt
   returning balance into nb;
  if nb is null then raise exception 'Insufficient balance'; end if;
  return nb;
end $$;

-- ───────────────────────── deposits ─────────────────────────
create table if not exists public.deposits (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  network text not null check (length(network) between 2 and 40),
  manual boolean not null default false,
  amount numeric(14,2) not null check (amount > 0),
  fee numeric(14,2) not null default 0,
  txid text,
  status text not null default 'pending' check (status in ('pending','completed','rejected')),
  note text,
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create function public.deposit_defaults() returns trigger
language plpgsql as $$
begin
  if coalesce((public.setting('maint'))::boolean, false) then raise exception 'Woopay is under maintenance. Please try again later.'; end if;
  if new.amount < coalesce((public.setting('min_dep'))::numeric, 10) then raise exception 'Minimum deposit is %', public.setting('min_dep'); end if;
  new.user_id := auth.uid(); new.status := 'pending';
  new.fee := round(new.amount * coalesce((public.setting('dep_fee_pct'))::numeric, 1) / 100, 2);
  new.reviewed_by := null; new.reviewed_at := null; new.note := null;
  return new;
end $$;
drop trigger if exists deposits_defaults on public.deposits;
create trigger deposits_defaults before insert on public.deposits
  for each row execute function public.deposit_defaults();
alter table public.deposits drop constraint if exists deposits_amount_check;
alter table public.deposits add constraint deposits_amount_check check (amount > 0);
alter table public.deposits drop constraint if exists deposits_network_check;
alter table public.deposits add constraint deposits_network_check check (length(network) between 2 and 40);
alter table public.deposits enable row level security;
drop policy if exists "own or finance reads" on public.deposits;
create policy "own or finance reads" on public.deposits for select
  using (user_id = auth.uid() or public.has_perm('funds'));
drop policy if exists "customer creates own" on public.deposits;
create policy "customer creates own" on public.deposits for insert
  with check (user_id = auth.uid());

-- ───────────────────────── withdrawals ─────────────────────────
create table if not exists public.withdrawals (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  method text not null check (method in ('USDT-TRC20','BANK')),
  address text not null,
  amount numeric(14,2) not null,
  fee numeric(14,2) not null,
  status text not null default 'pending' check (status in ('pending','completed','rejected','cancelled')),
  payout_ref text,
  note text,
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.withdrawals drop constraint if exists withdrawals_status_check;
alter table public.withdrawals add constraint withdrawals_status_check check (status in ('pending','completed','rejected','cancelled'));
alter table public.withdrawals enable row level security;
drop policy if exists "own or finance reads" on public.withdrawals;
create policy "own or finance reads" on public.withdrawals for select
  using (user_id = auth.uid() or public.has_perm('funds'));

-- the amount leaves the balance immediately and comes back if the request is rejected
create function public.request_withdrawal(m text, addr text, amt numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare mn numeric; f numeric; nid bigint; today numeric;
begin
  perform require_mfa();
  if coalesce((setting('maint'))::boolean, false) then raise exception 'Woopay is under maintenance. Please try again later.'; end if;
  if m = 'BANK' then mn := coalesce((setting('bank_min_wd'))::numeric, 100); f := coalesce((setting('bank_wd_fee'))::numeric, 15);
  elsif m = 'USDT-TRC20' then mn := coalesce((setting('min_wd'))::numeric, 20);
    f := coalesce((setting('wd_fee'))::numeric, 1) + round(coalesce(amt,0) * coalesce((setting('wd_fee_pct'))::numeric, 0) / 100, 2);
  else raise exception 'Unknown method'; end if;
  select coalesce(sum(amount), 0) into today from withdrawals
   where user_id = auth.uid() and status in ('pending','completed') and created_at > now() - interval '1 day';
  if today + coalesce(amt,0) > coalesce((setting('wd_day'))::numeric, 20000) then
    raise exception 'Daily withdrawal limit is %', setting('wd_day'); end if;
  if amt is null or amt < mn then raise exception 'Minimum withdrawal is %', mn; end if;
  if length(coalesce(addr,'')) < 6 then raise exception 'Address required'; end if;
  update profiles set balance = balance - amt
   where id = auth.uid() and status = 'active' and balance >= amt;
  if not found then raise exception 'Insufficient balance'; end if;
  insert into withdrawals(user_id, method, address, amount, fee)
  values (auth.uid(), m, addr, amt, f) returning id into nid;
  return nid;
end $$;

create function public.cancel_withdrawal(wd_id bigint) returns numeric
language plpgsql security definer set search_path = public as $$
declare w withdrawals; nb numeric;
begin
  perform require_mfa();
  select * into w from withdrawals where id = wd_id and user_id = auth.uid() for update;
  if w.id is null or w.status <> 'pending' then raise exception 'Withdrawal is not pending'; end if;
  update withdrawals set status = 'cancelled', reviewed_at = now() where id = wd_id;
  update profiles set balance = balance + w.amount where id = auth.uid() returning balance into nb;
  return nb;
end $$;

-- ───────────────────────── admin functions ─────────────────────────
create function public.admin_save_settings(d jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text; allowed text[] := array['min_dep','dep_fee_pct','min_wd','wd_fee','wd_fee_pct','bank_min_wd','bank_wd_fee','wd_day',
  'maint','reg','capt','kyc_req','staff_2fa','sess','auto_wd','ipw','bins'];
begin
  if my_role() is distinct from 'super' then raise exception 'Only a super admin can change settings'; end if;
  for k in select jsonb_object_keys(d) loop
    if not k = any(allowed) then raise exception 'Unknown setting %', k; end if;
    if k in ('maint','reg','capt','kyc_req','staff_2fa') and jsonb_typeof(d->k) <> 'boolean' then raise exception '% must be true/false', k; end if;
    if k = 'bins' and jsonb_typeof(d->k) <> 'object' then raise exception 'bins must be an object'; end if;
    if k = 'ipw' and jsonb_typeof(d->k) <> 'string' then raise exception 'ipw must be text'; end if;
    if k not in ('maint','reg','capt','kyc_req','staff_2fa','ipw','bins') and (jsonb_typeof(d->k) <> 'number' or (d->>k)::numeric < 0) then raise exception '% must be a positive number', k; end if;
  end loop;
  -- do not let a super admin lock themselves out with the IP allow-list
  if d ? 'ipw' and trim(d->>'ipw') <> '' then
    declare ok boolean := false; e text; ip inet;
    begin
      begin ip := client_ip()::inet; exception when others then ip := null; end;
      for e in select x from regexp_split_to_table(d->>'ipw', '[\s,;]+') x where x <> '' loop
        begin perform e::cidr; exception when others then raise exception 'Not an IP or CIDR: %', e; end;
        if ip is not null and ip <<= e::cidr then ok := true; end if;
      end loop;
      if not ok then raise exception 'Your current IP (%) is not in the list — add it first', coalesce(ip::text, 'unknown'); end if;
    end;
  end if;
  update app_settings set data = data || d, updated_at = now(), updated_by = auth.uid() where id = 1;
  perform log_action('act_set', (select string_agg(x, ', ') from jsonb_object_keys(d) x));
end $$;

create function public.admin_invite(target_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'super' then raise exception 'Only a super admin can invite staff'; end if;
  insert into staff_invites(email) values (lower(target_email)) on conflict (email) do update set created_at = now();
end $$;

-- which staff members have 2FA turned on (for the staff list)
create function public.staff_mfa() returns setof uuid
language sql stable security definer set search_path = public, auth as $$
  select distinct f.user_id from auth.mfa_factors f join public.profiles p on p.id = f.user_id
   where f.status = 'verified' and p.role <> 'customer' and public.has_perm('users.view')
$$;

create function public.admin_card_status(target uuid, card_id text, new_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('cards') then raise exception 'Not allowed'; end if;
  if new_status not in ('active','frozen','cancelled') then raise exception 'Bad status'; end if;
  update profiles set card_flags = card_flags || jsonb_build_object(card_id, new_status) where id = target;
  if not found then raise exception 'Not found'; end if;
  perform log_action(case new_status when 'frozen' then 'act_cfz' when 'cancelled' then 'act_ctm' else 'act_cuf' end, card_id);
end $$;

create function public.admin_set_role(target_email text, new_role text, must_change boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'super' then raise exception 'Only a super admin can change roles'; end if;
  if lower(target_email) = (select email from profiles where id = auth.uid()) then raise exception 'You cannot change your own role'; end if;
  if new_role not in ('customer','super','fin','comp','sup') then raise exception 'Unknown role'; end if;
  update profiles set role = new_role, must_change_pw = must_change, status = 'active' where email = lower(target_email);
  if not found then raise exception 'No account with that email'; end if;
  perform log_action('act_staff', lower(target_email) || ' → ' || new_role);
end $$;

create function public.admin_set_status(target uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
declare tr text;
begin
  select role into tr from profiles where id = target;
  if tr is null then raise exception 'Not found'; end if;
  if target = auth.uid() then raise exception 'You cannot change your own status'; end if;
  if tr = 'customer' and not has_perm('users.edit') then raise exception 'Not allowed'; end if;
  if tr <> 'customer' and my_role() is distinct from 'super' then raise exception 'Not allowed'; end if;
  if new_status not in ('active','frozen','disabled') then raise exception 'Bad status'; end if;
  update profiles set status = new_status where id = target;
  perform log_action(case when new_status = 'active' then 'act_unfreeze' else 'act_freeze' end, (select email from profiles where id = target));
end $$;

create function public.admin_set_kyc(target uuid, decision text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('kyc') then raise exception 'Not allowed'; end if;
  if decision not in ('verified','rejected') then raise exception 'Bad decision'; end if;
  update profiles set kyc = decision, kyc_note = note where id = target;
  perform log_action(case when decision = 'verified' then 'act_kyc_ok' else 'act_kyc_no' end, (select email from profiles where id = target));
end $$;

create function public.admin_adjust_balance(target uuid, delta numeric, reason text) returns numeric
language plpgsql security definer set search_path = public as $$
declare nb numeric;
begin
  if my_role() not in ('super','fin') then raise exception 'Not allowed'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Reason required'; end if;
  update profiles set balance = balance + delta where id = target and balance + delta >= 0 returning balance into nb;
  if nb is null then raise exception 'Balance cannot go below zero'; end if;
  perform log_action('act_adj', (select email from profiles where id = target) || ' ' || delta || ' · ' || reason);
  return nb;
end $$;

create function public.admin_deposit(dep_id bigint, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d deposits;
begin
  if not has_perm('funds') then raise exception 'Not allowed'; end if;
  select * into d from deposits where id = dep_id for update;
  if d.id is null or d.status <> 'pending' then raise exception 'Deposit is not pending'; end if;
  if approve then
    update deposits set status = 'completed', reviewed_by = auth.uid(), reviewed_at = now() where id = dep_id;
    update profiles set balance = balance + (d.amount - d.fee) where id = d.user_id;
    perform log_action('act_dep_ok', 'D' || dep_id);
  else
    update deposits set status = 'rejected', note = note, reviewed_by = auth.uid(), reviewed_at = now() where id = dep_id;
    perform log_action('act_dep_no', 'D' || dep_id);
  end if;
end $$;

create function public.admin_withdrawal(wd_id bigint, approve boolean, ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w withdrawals;
begin
  if not has_perm('funds') then raise exception 'Not allowed'; end if;
  select * into w from withdrawals where id = wd_id for update;
  if w.id is null or w.status <> 'pending' then raise exception 'Withdrawal is not pending'; end if;
  if approve then
    if coalesce(trim(ref),'') = '' then raise exception 'Payout reference required'; end if;
    update withdrawals set status = 'completed', payout_ref = ref, reviewed_by = auth.uid(), reviewed_at = now() where id = wd_id;
    perform log_action('act_wd_ok', 'W' || wd_id);
  else
    update withdrawals set status = 'rejected', note = ref, reviewed_by = auth.uid(), reviewed_at = now() where id = wd_id;
    update profiles set balance = balance + w.amount where id = w.user_id;
    perform log_action('act_wd_no', 'W' || wd_id);
  end if;
end $$;

-- ───────────────────────── announcements ─────────────────────────
create table if not exists public.announcements (
  id bigserial primary key,
  title text not null check (length(title) between 1 and 120),
  body text not null check (length(body) between 1 and 1000),
  audience text not null default 'au_all' check (audience in ('au_all','au_ver','au_biz','au_kyc')),
  channel text not null default 'ch_app' check (channel in ('ch_app','ch_mail','ch_both')),
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists "customers read theirs, staff read all" on public.announcements;
create policy "customers read theirs, staff read all" on public.announcements for select using (
  public.is_active_staff() or (
    channel <> 'ch_mail' and (
      audience = 'au_all'
      or (audience = 'au_ver' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.kyc = 'verified'))
      or (audience = 'au_kyc' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.kyc <> 'verified'))
    )));
drop policy if exists "broadcasters insert" on public.announcements;
create policy "broadcasters insert" on public.announcements for insert
  with check (public.has_perm('broadcast') and created_by = auth.uid());

-- ───────────────────────── tickets ─────────────────────────
create table if not exists public.tickets (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  category text not null default 'c_card' check (category in ('c_card','c_dep','c_acc','c_api')),
  subject text not null check (length(subject) between 1 and 120),
  status text not null default 'open' check (status in ('open','waiting','closed')),
  priority text not null default 'med' check (priority in ('high','med','low')),
  assignee uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create function public.ticket_defaults() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.user_id := auth.uid(); new.status := 'open'; new.assignee := null; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists tickets_defaults on public.tickets;
create trigger tickets_defaults before insert or update on public.tickets
  for each row execute function public.ticket_defaults();
alter table public.tickets enable row level security;
drop policy if exists "own or support reads" on public.tickets;
create policy "own or support reads" on public.tickets for select using (user_id = auth.uid() or public.has_perm('support'));
drop policy if exists "customer opens own" on public.tickets;
create policy "customer opens own" on public.tickets for insert with check (user_id = auth.uid());
drop policy if exists "support updates" on public.tickets;
create policy "support updates" on public.tickets for update using (public.has_perm('support'));

create table if not exists public.ticket_messages (
  id bigserial primary key,
  ticket_id bigint not null references public.tickets(id) on delete cascade,
  sender uuid default auth.uid() references public.profiles(id),
  sender_name text,
  from_staff boolean not null default false,
  internal boolean not null default false,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create function public.ticket_msg_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select user_id into owner from tickets where id = new.ticket_id;
  new.sender := auth.uid();
  new.sender_name := (select coalesce(name, email) from profiles where id = auth.uid());
  new.from_staff := (owner is distinct from auth.uid());
  if not new.from_staff then new.internal := false; end if;
  -- customer writes → ticket back to "open"; staff public reply → "waiting on customer"
  if not new.from_staff then update tickets set status = 'open' where id = new.ticket_id;
  elsif not new.internal then update tickets set status = 'waiting' where id = new.ticket_id and status = 'open';
  end if;
  return new;
end $$;
drop trigger if exists ticket_messages_defaults on public.ticket_messages;
create trigger ticket_messages_defaults before insert on public.ticket_messages
  for each row execute function public.ticket_msg_defaults();
alter table public.ticket_messages enable row level security;
drop policy if exists "read own (public) or support" on public.ticket_messages;
create policy "read own (public) or support" on public.ticket_messages for select using (
  public.has_perm('support')
  or (not internal and exists (select 1 from public.tickets t where t.id = ticket_id and t.user_id = auth.uid())));
drop policy if exists "owner or support writes" on public.ticket_messages;
create policy "owner or support writes" on public.ticket_messages for insert with check (
  public.has_perm('support')
  or exists (select 1 from public.tickets t where t.id = ticket_id and t.user_id = auth.uid()));

-- ───────────────────────── table permissions ─────────────────────────
-- explicit grants, so it works even if "Grant API access to new tables automatically" was left off
grant usage on schema public to anon, authenticated;
revoke all on public.app_settings, public.staff_invites, public.login_log from anon, authenticated;
revoke all on public.profiles, public.audit_log, public.deposits, public.withdrawals,
  public.announcements, public.tickets, public.ticket_messages from anon, authenticated;
grant select on public.app_settings to anon, authenticated;
grant select on public.login_log to authenticated;
grant select on public.profiles, public.audit_log, public.deposits, public.withdrawals,
  public.announcements, public.tickets, public.ticket_messages to authenticated;
grant insert on public.deposits, public.announcements, public.tickets, public.ticket_messages to authenticated;
grant update (status, priority, assignee) on public.tickets to authenticated;
grant update (name, last_seen, app_state) on public.profiles to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ───────────────────────── function permissions ─────────────────────────
revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_role, public.is_active_staff, public.has_perm(text) to authenticated;
grant execute on function public.my_ip, public.require_mfa, public.client_ip, public.ip_ok, public.submit_kyc(jsonb), public.log_login(text), public.admin_save_settings(jsonb),
  public.admin_invite(text), public.staff_mfa, public.setting(text), public.mfa_ok, public.spend_balance(numeric,text), public.clear_must_change,
  public.card_transfer(numeric), public.cancel_withdrawal(bigint), public.admin_card_status(uuid,text,text), public.request_withdrawal(text,text,numeric),
  public.admin_set_role(text,text,boolean), public.admin_set_status(uuid,text), public.admin_set_kyc(uuid,text,text),
  public.admin_adjust_balance(uuid,numeric,text), public.admin_deposit(bigint,boolean,text), public.admin_withdrawal(bigint,boolean,text)
  to authenticated;
revoke execute on function public.log_action(text,text), public.handle_new_user from authenticated, public;

-- ───────────────────────── realtime ─────────────────────────
do $$ declare t text; begin
  foreach t in array array['app_settings', 'profiles', 'deposits', 'withdrawals', 'announcements', 'tickets', 'ticket_messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ───────────────────────── KYC files (private storage bucket) ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc', 'kyc', false, 6291456, array['image/jpeg','image/png','image/webp','image/heic','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "kyc: upload own" on storage.objects;
drop policy if exists "kyc: replace own" on storage.objects;
drop policy if exists "kyc: read own or reviewers" on storage.objects;
create policy "kyc: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'kyc' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "kyc: replace own" on storage.objects for update to authenticated
  using (bucket_id = 'kyc' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "kyc: read own or reviewers" on storage.objects for select to authenticated
  using (bucket_id = 'kyc' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_perm('kyc')));

-- ───────────────────────── first super admin ─────────────────────────
-- 1) Sign up once in the customer app (or admin page) with your own email.
-- 2) Then run this line with that email:
-- update public.profiles set role = 'super' where email = 'you@example.com';
