-- Arbitrary Google Contacts custom fields ("userDefined") that have no dedicated column.
-- Array of { "key": string, "value": string }.
-- NULL = never synced from Google yet: pushes keep whatever custom fields Google already has.
alter table public.contacts
  add column if not exists custom_fields jsonb;
