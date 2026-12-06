begin;
create schema if not exists ballin_private;
revoke all on schema ballin_private from public;

create table ballin_private.admins (id uuid primary key references auth.users on delete cascade);
alter table ballin_private.admins enable row level security;

create function ballin_private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((auth.jwt()->>'is_anonymous')::boolean, true)
    and exists (select 1 from ballin_private.admins where id = auth.uid());
$$;
revoke all on function ballin_private.is_admin() from public;
grant usage on schema ballin_private to authenticated;
grant execute on function ballin_private.is_admin() to authenticated;

create table public.ballin_sessions (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  starts time not null default '10:30',
  ends time not null default '12:30',
  minutes int generated always as ((extract(epoch from (ends-starts))/60)::int) stored,
  status text not null check(status in ('confirmed','closed','no_basket','cancelled','archived')),
  exceptional boolean not null default false,
  note text not null default '' check(length(note)<=500),
  billable boolean not null default false,
  billing text not null default 'forecast' check(billing in ('forecast','final')),
  rate_cents int not null default 1500 check(rate_cents between 0 and 100000),
  check(ends > starts and extract(second from starts)=0 and extract(second from ends)=0),
  check(not billable or status not in ('no_basket','archived')),
  check(extract(isodow from day)=7 or exceptional)
);
create unique index ballin_active_slot on public.ballin_sessions(day,starts) where status<>'archived';

create table public.ballin_details (
  id boolean primary key default true check(id),
  practical text not null default '' check(length(practical)<=5000),
  pdf_path text not null default '' check(pdf_path='' or pdf_path ~ '^[a-f0-9-]+\.pdf$'),
  summary text not null default '' check(length(summary)<=10000),
  summary_approved boolean not null default false,
  check(summary='' or summary_approved)
);
insert into public.ballin_details default values;
create table public.ballin_payment_admin (
  id boolean primary key default true check(id),
  account_holder text not null default '' check(length(account_holder)<=150),
  iban text not null default '' check(iban='' or iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  twint text not null default '' check(length(twint)<=500),
  check((account_holder='' and iban='') or (account_holder<>'' and iban<>''))
);
insert into public.ballin_payment_admin default values;
alter table public.ballin_payment_admin enable row level security;
revoke all on public.ballin_payment_admin from public,anon,authenticated;
grant select,update on public.ballin_payment_admin to authenticated;
create policy ballin_payments_admin on public.ballin_payment_admin for all to authenticated
using((select ballin_private.is_admin()) and (select auth.jwt()->>'aal')='aal2')
with check((select ballin_private.is_admin()) and (select auth.jwt()->>'aal')='aal2');
create table public.ballin_announcements (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  body text not null check(length(trim(body)) between 1 and 2000)
);

create table ballin_private.participants (
  session_id uuid not null references public.ballin_sessions,
  owner_id uuid not null,
  first_name text not null,
  last_name text not null,
  name_key text generated always as (lower(first_name || ' ' || last_name)) stored,
  created_at timestamptz not null default now(),
  primary key(session_id,owner_id),
  unique(session_id,name_key)
);
create table ballin_private.join_limits (
  owner_id uuid primary key, last_attempt timestamptz not null
);
alter table ballin_private.participants enable row level security;
alter table ballin_private.join_limits enable row level security;

create table public.ballin_audit (
  id bigint generated always as identity primary key,
  actor uuid, action text not null, target text not null,
  record_id text not null, at timestamptz not null default now()
);
create function ballin_private.record_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='ballin_sessions' and tg_op='UPDATE' and old.billing='final' then
    if (old.day,old.starts,old.ends,old.rate_cents,old.billable,old.billing,old.status)
       is distinct from (new.day,new.starts,new.ends,new.rate_cents,new.billable,new.billing,new.status) then
      raise exception 'La facturation de cette session est définitive.';
    end if;
  end if;
  insert into public.ballin_audit(actor,action,target,record_id)
  values(auth.uid(),tg_op,tg_table_name,coalesce(to_jsonb(new)->>'id',to_jsonb(old)->>'id','site'));
  return null;
end $$;
create trigger ballin_session_audit after insert or update on public.ballin_sessions
for each row execute function ballin_private.record_change();
create trigger ballin_details_audit after update on public.ballin_details
for each row execute function ballin_private.record_change();
create trigger ballin_payments_audit after update on public.ballin_payment_admin
for each row execute function ballin_private.record_change();
create trigger ballin_announcements_audit after insert or update or delete on public.ballin_announcements
for each row execute function ballin_private.record_change();

alter table public.ballin_sessions enable row level security;
alter table public.ballin_details enable row level security;
alter table public.ballin_announcements enable row level security;
alter table public.ballin_audit enable row level security;
revoke all on public.ballin_sessions,public.ballin_details,public.ballin_announcements,public.ballin_audit from public,anon,authenticated;
grant select on public.ballin_sessions,public.ballin_details,public.ballin_announcements to anon,authenticated;
grant insert,update on public.ballin_sessions to authenticated;
grant update on public.ballin_details to authenticated;
grant insert,update,delete on public.ballin_announcements to authenticated;
grant select on public.ballin_audit to authenticated;
create policy ballin_sessions_read on public.ballin_sessions for select to anon,authenticated
using(status<>'archived');
create policy ballin_sessions_insert on public.ballin_sessions for insert to authenticated
with check((select ballin_private.is_admin()));
create policy ballin_sessions_update on public.ballin_sessions for update to authenticated
using((select ballin_private.is_admin())) with check((select ballin_private.is_admin()));
create policy ballin_details_read on public.ballin_details for select to anon,authenticated using(true);
create policy ballin_details_write on public.ballin_details for update to authenticated
using((select ballin_private.is_admin()) and (select auth.jwt()->>'aal')='aal2')
with check((select ballin_private.is_admin()) and (select auth.jwt()->>'aal')='aal2');
create policy ballin_announcements_read on public.ballin_announcements for select to anon,authenticated using(true);
create policy ballin_announcements_write on public.ballin_announcements for all to authenticated
using((select ballin_private.is_admin())) with check((select ballin_private.is_admin()));
create policy ballin_audit_read on public.ballin_audit for select to authenticated
using((select ballin_private.is_admin()));

create function public.ballin_counts(slot_ids uuid[]) returns table(session_id uuid, total bigint)
language sql stable security definer set search_path = '' as $$
  select p.session_id,count(*) from ballin_private.participants p
  join public.ballin_sessions s on s.id=p.session_id
  where cardinality(slot_ids)<=400 and s.status='confirmed' and p.session_id=any(slot_ids) group by p.session_id;
$$;
create function public.ballin_mine() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.session_id from ballin_private.participants p join public.ballin_sessions s on s.id=p.session_id
  where p.owner_id=auth.uid() and s.status='confirmed' and s.day >= (now() at time zone 'Europe/Zurich')::date;
$$;
create function public.ballin_join(slot uuid, given text, family text) returns text
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); allowed uuid; booked public.ballin_sessions;
begin
  if actor is null then return 'Connexion requise.'; end if;
  given:=regexp_replace(btrim(given),'[[:space:]]+',' ','g');
  family:=regexp_replace(btrim(family),'[[:space:]]+',' ','g');
  if given is null or family is null or given !~ '^[[:alpha:]][[:alpha:] .’''-]{0,49}$'
      or family !~ '^[[:alpha:]][[:alpha:] .’''-]{0,49}$' then
    return 'Vérifie le prénom et le nom.';
  end if;
  insert into ballin_private.join_limits(owner_id,last_attempt) values(actor,now())
  on conflict(owner_id) do update set last_attempt=excluded.last_attempt
  where ballin_private.join_limits.last_attempt < now()-interval '4 seconds' returning owner_id into allowed;
  if allowed is null then return 'Réessaie dans quelques secondes.'; end if;
  select * into booked from public.ballin_sessions where id=slot for update;
  if not found or booked.status<>'confirmed' or booked.day+booked.starts <= now() at time zone 'Europe/Zurich'
  then return 'Les inscriptions sont fermées.'; end if;
  if exists(select 1 from ballin_private.participants where session_id=slot and owner_id=actor) then return ''; end if;
  if (select count(*) from ballin_private.participants where session_id=slot)>=100 then return 'Session complète.'; end if;
  insert into ballin_private.participants(session_id,owner_id,first_name,last_name)
    values(slot,actor,given,family) on conflict do nothing;
  if not found then return 'Une inscription existe déjà sous ce nom.'; end if;
  return '';
end $$;
create function public.ballin_leave(slot uuid) returns void
language sql security definer set search_path = '' as $$
  delete from ballin_private.participants p using public.ballin_sessions s
  where p.session_id=slot and p.session_id=s.id and p.owner_id=auth.uid()
    and s.day+s.starts > now() at time zone 'Europe/Zurich';
$$;
create function public.ballin_admin_list(slot uuid) returns table(owner uuid,first_name text,last_name text)
language sql stable security definer set search_path = '' as $$
  select owner_id,first_name,last_name from ballin_private.participants
  where session_id=slot and ballin_private.is_admin() order by last_name,first_name;
$$;
create function public.ballin_admin_remove(slot uuid, player uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not ballin_private.is_admin() then raise exception 'Accès refusé'; end if;
  delete from ballin_private.participants where session_id=slot and owner_id=player;
  if found then insert into public.ballin_audit(actor,action,target,record_id)
    values(auth.uid(),'DELETE','participation',slot::text); end if;
end $$;
create function public.ballin_admin_access() returns boolean
language sql stable security invoker set search_path = '' as $$
  select ballin_private.is_admin();
$$;
revoke all on function public.ballin_counts(uuid[]),public.ballin_mine(),public.ballin_join(uuid,text,text),
  public.ballin_leave(uuid),public.ballin_admin_list(uuid),public.ballin_admin_remove(uuid,uuid),public.ballin_admin_access()
from public,anon,authenticated;
grant execute on function public.ballin_counts(uuid[]) to anon,authenticated;
grant execute on function public.ballin_mine(),public.ballin_join(uuid,text,text),public.ballin_leave(uuid),
  public.ballin_admin_list(uuid),public.ballin_admin_remove(uuid,uuid),public.ballin_admin_access() to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ballin-rules','ballin-rules',false,10485760,array['application/pdf']);
create policy ballin_rules_read on storage.objects for select to anon,authenticated
using(bucket_id='ballin-rules' and name=(select pdf_path from public.ballin_details where id));
create policy ballin_rules_upload on storage.objects for insert to authenticated
with check(bucket_id='ballin-rules' and (select ballin_private.is_admin()) and (select auth.jwt()->>'aal')='aal2');
commit;
