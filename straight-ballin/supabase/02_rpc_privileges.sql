begin;
grant usage on schema ballin_private to anon;
alter function public.ballin_counts(uuid[]) set schema ballin_private;
alter function public.ballin_mine() set schema ballin_private;
alter function public.ballin_join(uuid,text,text) set schema ballin_private;
alter function public.ballin_leave(uuid) set schema ballin_private;
alter function public.ballin_admin_list(uuid) set schema ballin_private;
alter function public.ballin_admin_remove(uuid,uuid) set schema ballin_private;
create function public.ballin_counts(slot_ids uuid[]) returns table(session_id uuid,total bigint)
language sql stable set search_path='' as $$ select * from ballin_private.ballin_counts(slot_ids); $$;
create function public.ballin_mine() returns setof uuid
language sql stable set search_path='' as $$ select * from ballin_private.ballin_mine(); $$;
create function public.ballin_join(slot uuid,given text,family text) returns text
language sql set search_path='' as $$ select ballin_private.ballin_join(slot,given,family); $$;
create function public.ballin_leave(slot uuid) returns void
language sql set search_path='' as $$ select ballin_private.ballin_leave(slot); $$;
create function public.ballin_admin_list(slot uuid) returns table(owner uuid,first_name text,last_name text)
language sql stable set search_path='' as $$ select * from ballin_private.ballin_admin_list(slot); $$;
create function public.ballin_admin_remove(slot uuid,player uuid) returns void
language sql set search_path='' as $$ select ballin_private.ballin_admin_remove(slot,player); $$;
revoke all on function public.ballin_counts(uuid[]),public.ballin_mine(),public.ballin_join(uuid,text,text),
  public.ballin_leave(uuid),public.ballin_admin_list(uuid),public.ballin_admin_remove(uuid,uuid)
from public,anon,authenticated;
grant execute on function public.ballin_counts(uuid[]) to anon,authenticated;
grant execute on function public.ballin_mine(),public.ballin_join(uuid,text,text),public.ballin_leave(uuid),
  public.ballin_admin_list(uuid),public.ballin_admin_remove(uuid,uuid) to authenticated;
commit;
