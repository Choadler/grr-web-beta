ALTER TABLE gt_events ADD COLUMN logo_id TEXT;

CREATE UNIQUE INDEX gt_events_logo_id ON gt_events(logo_id) WHERE logo_id IS NOT NULL;
