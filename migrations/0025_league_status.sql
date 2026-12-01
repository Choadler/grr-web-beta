CREATE TABLE IF NOT EXISTS league_status (
  league TEXT PRIMARY KEY NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1))
);

INSERT INTO league_status (league, active) VALUES ('indycar', 0)
ON CONFLICT (league) DO NOTHING;
