-- Google Calendar descriptions edited on the web come back as HTML (<br>, <b>, <a href>,
-- &nbsp;, &#10; …), and email-style text wraps links/addresses in angle brackets
-- (<http://…>, <name@x.com>). strip_html turns all of that into plain text, keeping the
-- visible text, link URLs and addresses. Used by the Google import RPCs and to clean
-- existing rows.
create or replace function public.strip_html(p text)
returns text
language plpgsql
immutable
as $function$
declare
  d text := p;
  m text[];
  -- Only real HTML tag names are stripped, so text like "a < b και 3>2" is left alone.
  tags constant text := '(a|abbr|b|big|blockquote|body|br|center|code|del|div|em|font|h[1-6]|head|hr|html|i|img|ins|li|meta|ol|p|pre|s|small|span|strike|strong|sub|sup|table|tbody|td|th|thead|title|tr|u|ul)';
  had_html boolean;
begin
  if d is null or d !~ '[<&]' then
    return d;
  end if;
  had_html := d ~* ('</?' || tags || '[\s/>]');

  -- line-breaking tags → newline, list items → bullet
  d := regexp_replace(d, '<br\s*/?>', E'\n', 'gi');
  d := regexp_replace(d, '</(p|div|li|h[1-6]|tr|ul|ol|blockquote)\s*>', E'\n', 'gi');
  d := regexp_replace(d, '<li(\s[^<>]*)?>', '• ', 'gi');

  -- <a href="URL">text</a> → "text (URL)", or just URL when the text is the URL
  d := regexp_replace(d, '<a\s[^<>]*href\s*=\s*"([^"]*)"[^<>]*>\s*\1\s*</a\s*>', '\1', 'gi');
  d := regexp_replace(d, '<a\s[^<>]*href\s*=\s*"([^"]*)"[^<>]*>([^<]*)</a\s*>', '\2 (\1)', 'gi');

  -- any remaining known HTML tag, opening or closing, with or without attributes
  d := regexp_replace(d, '</?' || tags || '(\s[^<>]*)?/?>', '', 'gi');

  if had_html then
    d := regexp_replace(d, E'•[ \t]*\n+[ \t]*', '• ', 'g');   -- "<li><p>" leaves "• \n"
    d := regexp_replace(d, E'\n[ \t]*\n([ \t]*\n)+', E'\n\n', 'g');  -- max one blank line
    d := regexp_replace(d, E'^\\s+|\\s+$', '', 'g');
  end if;

  -- angle-bracket wrapped links / emails: <http://…> → http://…, <a@b.c> → a@b.c
  d := regexp_replace(d, '<((https?|ftp|mailto):[^<>\s]+)>', '\1', 'gi');
  d := regexp_replace(d, '<([^<>\s@]+@[^<>\s]+)>', '\1', 'g');

  -- entities
  d := replace(d, '&nbsp;', ' ');
  d := replace(d, '&lt;', '<');
  d := replace(d, '&gt;', '>');
  d := replace(d, '&quot;', '"');
  d := replace(d, '&apos;', '''');
  for m in select regexp_matches(d, '&#([0-9]{1,7});', 'g') loop
    if m[1]::int between 1 and 1114111 then
      d := replace(d, '&#' || m[1] || ';', chr(m[1]::int));
    end if;
  end loop;
  for m in select regexp_matches(d, '&#[xX]([0-9a-fA-F]{1,6});', 'g') loop
    if ('x' || lpad(m[1], 8, '0'))::bit(32)::int between 1 and 1114111 then
      d := regexp_replace(d, '&#[xX]' || m[1] || ';', chr(('x' || lpad(m[1], 8, '0'))::bit(32)::int), 'g');
    end if;
  end loop;
  d := replace(d, '&amp;', '&');  -- last, so "&amp;lt;" decodes to the text "&lt;"

  return d;
end;
$function$;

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
    strip_html(e->>'description'),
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

create or replace function upsert_google_calls(p_tenant_id uuid, p_events jsonb)
returns integer
language plpgsql
as $$
declare
  v_count integer := 0;
begin
  with events as (
    select
      (e->>'google_event_id') as google_event_id,
      nullif(e->>'caller_name', '') as caller_name,
      strip_html(e->>'description') as description,
      nullif(e->>'due_date', '')::date as due_date,
      nullif(e->>'due_time', '')::time as due_time
    from jsonb_array_elements(p_events) as e
  ),
  updated as (
    update calls c
    set
      caller_name = coalesce(ev.caller_name, c.caller_name),
      description = ev.description,
      created_at = case
        when ev.due_date is null then c.created_at
        else (ev.due_date + coalesce(ev.due_time, (c.created_at at time zone 'Europe/Athens')::time))
          at time zone 'Europe/Athens'
      end
    from events ev
    where c.tenant_id = p_tenant_id
      and c.google_event_id = ev.google_event_id
    returning c.id
  )
  select count(*) into v_count from updated;

  return v_count;
end;
$$;

-- Clean existing rows
update public.tasks set description = public.strip_html(description)
where description is distinct from public.strip_html(description);

update public.calls set description = public.strip_html(description)
where description is distinct from public.strip_html(description);
