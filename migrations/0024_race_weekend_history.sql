-- Bound track/config/date searches across seasons without scanning result history.
CREATE INDEX IF NOT EXISTS idx_cup_weekend_track ON cup_events(lower(trim(track)),lower(trim(track_config)),race_date DESC);
CREATE INDEX IF NOT EXISTS idx_gt_weekend_track ON gt_events(lower(trim(track)),lower(trim(track_config)),race_date DESC);
CREATE INDEX IF NOT EXISTS idx_indy_weekend_track ON indy_events(lower(trim(track)),race_date DESC);
