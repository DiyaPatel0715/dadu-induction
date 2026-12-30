-- Support multi-contact bodies on G Block Help Desk (SUC office bearers, CRC 5 members, EC 3 members)

ALTER TABLE department_help_desks
  ADD COLUMN IF NOT EXISTS contact_label TEXT NOT NULL DEFAULT 'StuCCAN Contact',
  ADD COLUMN IF NOT EXISTS contacts JSONB NOT NULL DEFAULT '[]'::jsonb;
