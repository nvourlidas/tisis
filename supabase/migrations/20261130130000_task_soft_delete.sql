-- Tasks whose Google Calendar event was deleted are soft-deleted (deleted_at set) instead
-- of being marked done. They are hidden from every task list/calendar and live on the
-- "Deleted tasks" page until restored or permanently deleted.
alter table public.tasks add column if not exists deleted_at timestamptz;

create index if not exists tasks_tenant_deleted_at_idx
  on public.tasks (tenant_id, deleted_at)
  where deleted_at is not null;

-- If an event that was deleted in Google comes back (restored from Google's trash), the
-- import un-deletes the task.
create or replace function public.upsert_google_tasks(p_tenant_id uuid, p_events jsonb)
returns integer
language plpgsql
as $function$
declare
  affected int;
begin
  insert into tasks (tenant_id, title, description, due_date, due_time, status, google_event_id, case_id, category)
  select
    p_tenant_id,
    e->>'title',
    e->>'description',
    nullif(e->>'due_date', '')::date,
    nullif(e->>'due_time', '')::time,
    'open',
    e->>'google_event_id',
    c.id,
    nullif(e->>'category', '')
  from jsonb_array_elements(p_events) e
  -- only accept a case that belongs to this tenant
  left join cases c on c.id = nullif(e->>'case_id', '')::uuid and c.tenant_id = p_tenant_id
  on conflict (google_event_id)
  do update set
    title       = excluded.title,
    description = excluded.description,
    due_date    = excluded.due_date,
    due_time    = excluded.due_time,
    case_id     = coalesce(tasks.case_id, excluded.case_id),
    category    = coalesce(tasks.category, excluded.category),
    deleted_at  = null;

  get diagnostics affected = row_count;
  return affected;
end;
$function$;
