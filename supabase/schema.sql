-- Woopay — Supabase schema
-- Run once in Supabase → SQL Editor → New query → paste everything → Run.
-- Safe to run again: it drops and recreates the Woopay objects (NOT your auth users).

-- ───────────────────────── clean re-run ─────────────────────────
drop trigger if exists on_auth_user_created on auth.users;
drop table if exists public.audit_log, public.ticket_messages, public.tickets, public.announcements,
  public.withdrawals, public.deposits, public.profiles cascade;
drop function if exists public.handle_new_user, public.my_role, public.is_active_staff, public.has_perm(text),
  public.log_action(text,text), public.submit_kyc, public.save_app_state(jsonb), public.spend_balance(numeric,text),
  public.request_withdrawal(text,text,numeric), public.admin_set_role(text,text,boolean), public.admin_set_status(uuid,text),
  public.admin_set_kyc(uuid,text,text), public.admin_adjust_balance(uuid,numeric,text), public.admin_deposit(bigint,boolean,text),
  public.admin_withdrawal(bigint,boolean,text), public.deposit_defaults, public.ticket_msg_defaults, public.ticket_defaults,
  public.clear_must_change, public.card_transfer(numeric), public.cancel_withdrawal(bigint),
  public.admin_card_status(uuid,text,text) cascade;

-- ───────────────────────── profiles ─────────────────────────
create table public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text unique not null,
  name        text,
  role        text not null default 'customer' check (role in ('customer','super','fin','comp','sup')),
  status      text not null default 'active'   check (status in ('active','frozen','disabled')),
  kyc         text not null default 'none'     check (kyc in ('none','pending','verified','rejected')),
  kyc_note    text,
  balance     numeric(14,2) not null default 0 check (balance >= 0),
  card_funds  numeric(14,2) not null default 0 check (card_funds >= 0), -- money moved onto the customer's cards
  card_flags  jsonb not null default '{}'::jsonb,   -- admin freezes / terminations, by card id
  must_change_pw boolean not null default false,
  app_state   jsonb not null default '{}'::jsonb,   -- cards, orders… saved by the customer app
  created_at  timestamptz not null default now(),
  last_seen   timestamptz
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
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
create function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and status = 'active'
$$;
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
create policy "own or staff can read" on public.profiles for select
  using (id = auth.uid() or public.has_perm('users.view'));
create policy "own row update" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
-- customers may only touch these columns directly; everything else goes through functions
revoke update on public.profiles from authenticated, anon;
grant update (name, last_seen, app_state) on public.profiles to authenticated;

-- ───────────────────────── audit log ─────────────────────────
create table public.audit_log (
  id bigserial primary key,
  actor uuid references public.profiles(id) on delete set null,
  actor_email text,
  action text not null,
  target text,
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
create policy "super reads audit" on public.audit_log for select using (public.my_role() = 'super');

create function public.log_action(a text, tgt text) returns void
language sql security definer set search_path = public as $$
  insert into audit_log(actor, actor_email, action, target)
  values (auth.uid(), (select email from profiles where id = auth.uid()), a, tgt)
$$;

-- ───────────────────────── customer functions ─────────────────────────
create function public.submit_kyc() returns void
language plpgsql security definer set search_path = public as $$
begin
  update profiles set kyc = 'pending', kyc_note = null
   where id = auth.uid() and kyc in ('none','rejected');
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
  if amt is null or amt <= 0 then raise exception 'Invalid amount'; end if;
  update profiles set balance = balance - amt
   where id = auth.uid() and status = 'active' and balance >= amt
   returning balance into nb;
  if nb is null then raise exception 'Insufficient balance'; end if;
  return nb;
end $$;

-- ───────────────────────── deposits ─────────────────────────
create table public.deposits (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  network text not null check (length(network) between 2 and 40),
  manual boolean not null default false,
  amount numeric(14,2) not null check (amount >= 10),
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
  new.user_id := auth.uid(); new.status := 'pending'; new.fee := round(new.amount * 0.01, 2);
  new.reviewed_by := null; new.reviewed_at := null; new.note := null;
  return new;
end $$;
create trigger deposits_defaults before insert on public.deposits
  for each row execute function public.deposit_defaults();
alter table public.deposits enable row level security;
create policy "own or finance reads" on public.deposits for select
  using (user_id = auth.uid() or public.has_perm('funds'));
create policy "customer creates own" on public.deposits for insert
  with check (user_id = auth.uid());

-- ───────────────────────── withdrawals ─────────────────────────
create table public.withdrawals (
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
alter table public.withdrawals enable row level security;
create policy "own or finance reads" on public.withdrawals for select
  using (user_id = auth.uid() or public.has_perm('funds'));

-- the amount leaves the balance immediately and comes back if the request is rejected
create function public.request_withdrawal(m text, addr text, amt numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare mn numeric; f numeric; nid bigint;
begin
  if m = 'BANK' then mn := 100; f := 15; elsif m = 'USDT-TRC20' then mn := 20; f := 1;
  else raise exception 'Unknown method'; end if;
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
  select * into w from withdrawals where id = wd_id and user_id = auth.uid() for update;
  if w.id is null or w.status <> 'pending' then raise exception 'Withdrawal is not pending'; end if;
  update withdrawals set status = 'cancelled', reviewed_at = now() where id = wd_id;
  update profiles set balance = balance + w.amount where id = auth.uid() returning balance into nb;
  return nb;
end $$;

-- ───────────────────────── admin functions ─────────────────────────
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
create table public.announcements (
  id bigserial primary key,
  title text not null check (length(title) between 1 and 120),
  body text not null check (length(body) between 1 and 1000),
  audience text not null default 'au_all' check (audience in ('au_all','au_ver','au_biz','au_kyc')),
  channel text not null default 'ch_app' check (channel in ('ch_app','ch_mail','ch_both')),
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
create policy "customers read theirs, staff read all" on public.announcements for select using (
  public.is_active_staff() or (
    channel <> 'ch_mail' and (
      audience = 'au_all'
      or (audience = 'au_ver' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.kyc = 'verified'))
      or (audience = 'au_kyc' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.kyc <> 'verified'))
    )));
create policy "broadcasters insert" on public.announcements for insert
  with check (public.has_perm('broadcast') and created_by = auth.uid());

-- ───────────────────────── tickets ─────────────────────────
create table public.tickets (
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
create trigger tickets_defaults before insert or update on public.tickets
  for each row execute function public.ticket_defaults();
alter table public.tickets enable row level security;
create policy "own or support reads" on public.tickets for select using (user_id = auth.uid() or public.has_perm('support'));
create policy "customer opens own" on public.tickets for insert with check (user_id = auth.uid());
create policy "support updates" on public.tickets for update using (public.has_perm('support'));

create table public.ticket_messages (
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
create trigger ticket_messages_defaults before insert on public.ticket_messages
  for each row execute function public.ticket_msg_defaults();
alter table public.ticket_messages enable row level security;
create policy "read own (public) or support" on public.ticket_messages for select using (
  public.has_perm('support')
  or (not internal and exists (select 1 from public.tickets t where t.id = ticket_id and t.user_id = auth.uid())));
create policy "owner or support writes" on public.ticket_messages for insert with check (
  public.has_perm('support')
  or exists (select 1 from public.tickets t where t.id = ticket_id and t.user_id = auth.uid()));

-- ───────────────────────── table permissions ─────────────────────────
-- explicit grants, so it works even if "Grant API access to new tables automatically" was left off
grant usage on schema public to anon, authenticated;
revoke all on public.profiles, public.audit_log, public.deposits, public.withdrawals,
  public.announcements, public.tickets, public.ticket_messages from anon, authenticated;
grant select on public.profiles, public.audit_log, public.deposits, public.withdrawals,
  public.announcements, public.tickets, public.ticket_messages to authenticated;
grant insert on public.deposits, public.announcements, public.tickets, public.ticket_messages to authenticated;
grant update (status, priority, assignee) on public.tickets to authenticated;
grant update (name, last_seen, app_state) on public.profiles to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ───────────────────────── function permissions ─────────────────────────
revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_role, public.is_active_staff, public.has_perm(text) to authenticated;
grant execute on function public.submit_kyc, public.spend_balance(numeric,text), public.clear_must_change,
  public.card_transfer(numeric), public.cancel_withdrawal(bigint), public.admin_card_status(uuid,text,text), public.request_withdrawal(text,text,numeric),
  public.admin_set_role(text,text,boolean), public.admin_set_status(uuid,text), public.admin_set_kyc(uuid,text,text),
  public.admin_adjust_balance(uuid,numeric,text), public.admin_deposit(bigint,boolean,text), public.admin_withdrawal(bigint,boolean,text)
  to authenticated;
revoke execute on function public.log_action(text,text), public.handle_new_user from authenticated, public;

-- ───────────────────────── realtime ─────────────────────────
alter publication supabase_realtime add table public.profiles, public.deposits, public.withdrawals,
  public.announcements, public.tickets, public.ticket_messages;

-- ───────────────────────── first super admin ─────────────────────────
-- 1) Sign up once in the customer app (or admin page) with your own email.
-- 2) Then run this line with that email:
-- update public.profiles set role = 'super' where email = 'you@example.com';
