INSERT INTO league_status (league, active) VALUES ('grrx-rally', 1)
ON CONFLICT (league) DO NOTHING;

CREATE TABLE IF NOT EXISTS grrx_seasons (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  year TEXT,
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  is_complete INTEGER NOT NULL DEFAULT 0 CHECK (is_complete IN (0, 1)),
  default_format_template_id TEXT,
  default_scoring_template_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_grrx_one_active_season
  ON grrx_seasons(status) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS grrx_roster_entries (
  id TEXT PRIMARY KEY NOT NULL,
  season_id TEXT NOT NULL REFERENCES grrx_seasons(id) ON DELETE CASCADE,
  driver_key TEXT NOT NULL,
  customer_id INTEGER,
  driver_name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (season_id, driver_key)
);
CREATE INDEX IF NOT EXISTS idx_grrx_roster_season_active
  ON grrx_roster_entries(season_id, active, driver_name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_grrx_roster_customer
  ON grrx_roster_entries(season_id, customer_id) WHERE customer_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS grrx_format_templates (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  race_type TEXT NOT NULL CHECK (race_type IN ('standard', 'heat')),
  config_json TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_grrx_format_templates_active
  ON grrx_format_templates(archived, race_type, name);

CREATE TABLE IF NOT EXISTS grrx_scoring_templates (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_grrx_scoring_templates_active
  ON grrx_scoring_templates(archived, name);

CREATE TABLE IF NOT EXISTS grrx_league_settings (
  setting_key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS grrx_events (
  id TEXT PRIMARY KEY NOT NULL,
  season_id TEXT NOT NULL REFERENCES grrx_seasons(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  track TEXT NOT NULL,
  track_config TEXT,
  race_date TEXT NOT NULL,
  race_time TEXT,
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  race_type TEXT NOT NULL CHECK (race_type IN ('standard', 'heat')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in-progress', 'awaiting-results', 'provisional', 'official', 'cancelled')),
  description TEXT,
  format_template_id TEXT,
  scoring_template_id TEXT,
  format_snapshot_json TEXT NOT NULL,
  scoring_snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (season_id, round_number)
);
CREATE INDEX IF NOT EXISTS idx_grrx_events_season_date
  ON grrx_events(season_id, race_date, round_number);
CREATE INDEX IF NOT EXISTS idx_grrx_events_status_date
  ON grrx_events(status, race_date);

CREATE TABLE IF NOT EXISTS grrx_event_sessions (
  event_id TEXT NOT NULL REFERENCES grrx_events(id) ON DELETE CASCADE,
  session_key TEXT NOT NULL,
  session_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('practice', 'qualifying', 'heat', 'semifinal', 'lcq', 'consolation', 'feature', 'custom')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in-progress', 'complete', 'cancelled')),
  max_grid_size INTEGER NOT NULL CHECK (max_grid_size > 0 AND max_grid_size <= 128),
  laps INTEGER,
  duration_minutes REAL,
  scoring_mode TEXT NOT NULL DEFAULT 'championship' CHECK (scoring_mode IN ('championship', 'progression', 'both', 'none')),
  definition_json TEXT NOT NULL,
  PRIMARY KEY (event_id, session_key)
);
CREATE INDEX IF NOT EXISTS idx_grrx_sessions_event_order
  ON grrx_event_sessions(event_id, session_order);

CREATE TABLE IF NOT EXISTS grrx_session_entries (
  event_id TEXT NOT NULL,
  session_key TEXT NOT NULL,
  driver_key TEXT NOT NULL,
  customer_id INTEGER,
  driver_name TEXT NOT NULL,
  starting_position INTEGER,
  assignment_source TEXT NOT NULL DEFAULT 'manual',
  random_seed TEXT,
  PRIMARY KEY (event_id, session_key, driver_key),
  FOREIGN KEY (event_id, session_key) REFERENCES grrx_event_sessions(event_id, session_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_grrx_entries_session_grid
  ON grrx_session_entries(event_id, session_key, starting_position);

CREATE TABLE IF NOT EXISTS grrx_session_results (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL,
  session_key TEXT NOT NULL,
  driver_key TEXT NOT NULL,
  customer_id INTEGER,
  driver_name TEXT NOT NULL,
  start_position INTEGER,
  finish_position INTEGER,
  laps_completed INTEGER NOT NULL DEFAULT 0,
  fastest_lap INTEGER NOT NULL DEFAULT 0 CHECK (fastest_lap IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'finished' CHECK (status IN ('finished', 'dns', 'dnf', 'dq', 'dnq', 'withdrawn', 'eliminated')),
  bonus_flags_json TEXT NOT NULL DEFAULT '[]',
  progression_points REAL NOT NULL DEFAULT 0,
  championship_points REAL NOT NULL DEFAULT 0,
  bonus_points REAL NOT NULL DEFAULT 0,
  manual_adjustment REAL NOT NULL DEFAULT 0,
  note TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (event_id, session_key, driver_key),
  FOREIGN KEY (event_id, session_key) REFERENCES grrx_event_sessions(event_id, session_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_grrx_results_session_position
  ON grrx_session_results(event_id, session_key, finish_position);
CREATE INDEX IF NOT EXISTS idx_grrx_results_driver
  ON grrx_session_results(driver_key, event_id);

CREATE TABLE IF NOT EXISTS grrx_event_points (
  event_id TEXT NOT NULL REFERENCES grrx_events(id) ON DELETE CASCADE,
  season_id TEXT NOT NULL REFERENCES grrx_seasons(id) ON DELETE CASCADE,
  driver_key TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  total_points REAL NOT NULL DEFAULT 0,
  breakdown_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, driver_key)
);
CREATE INDEX IF NOT EXISTS idx_grrx_event_points_season_driver
  ON grrx_event_points(season_id, driver_key, total_points);

CREATE TABLE IF NOT EXISTS grrx_event_adjustments (
  event_id TEXT NOT NULL REFERENCES grrx_events(id) ON DELETE CASCADE,
  driver_key TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  points REAL NOT NULL,
  reason TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, driver_key)
);

CREATE TABLE IF NOT EXISTS grrx_audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT REFERENCES grrx_events(id) ON DELETE SET NULL,
  actor TEXT,
  action TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_grrx_audit_event_created
  ON grrx_audit_log(event_id, created_at);

CREATE TRIGGER IF NOT EXISTS grrx_event_points_season_insert
BEFORE INSERT ON grrx_event_points
WHEN NOT EXISTS (SELECT 1 FROM grrx_events WHERE id = NEW.event_id AND season_id = NEW.season_id)
BEGIN SELECT RAISE(ABORT, 'GRRx Rally event points season does not match its event'); END;

CREATE TRIGGER IF NOT EXISTS grrx_event_points_season_update
BEFORE UPDATE OF event_id, season_id ON grrx_event_points
WHEN NOT EXISTS (SELECT 1 FROM grrx_events WHERE id = NEW.event_id AND season_id = NEW.season_id)
BEGIN SELECT RAISE(ABORT, 'GRRx Rally event points season does not match its event'); END;
