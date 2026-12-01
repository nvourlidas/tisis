-- New cases link directly to one contact (replaces client_id + case_contacts for new cases).
-- Existing cases keep uses_contact = false and continue to use client_id / case_contacts.

ALTER TABLE cases
  ADD COLUMN IF NOT EXISTS contact_id uuid;

ALTER TABLE cases
  ADD CONSTRAINT cases_contact_id_fkey
  FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS cases_contact_id_idx ON cases(contact_id);

-- Existing rows get false; every row inserted afterwards defaults to true.
ALTER TABLE cases
  ADD COLUMN IF NOT EXISTS uses_contact boolean NOT NULL DEFAULT false;

ALTER TABLE cases
  ALTER COLUMN uses_contact SET DEFAULT true;
