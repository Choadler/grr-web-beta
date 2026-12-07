CREATE TABLE wrapped_editions (
  year INTEGER PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','soon','live','archived')),
  banner INTEGER NOT NULL DEFAULT 1 CHECK (banner IN (0,1)),
  config TEXT NOT NULL,
  draft TEXT,
  published TEXT,
  published_at TEXT,
  generation_error TEXT
);

CREATE TABLE wrapped_versions (
  id TEXT PRIMARY KEY,
  year INTEGER NOT NULL REFERENCES wrapped_editions(year),
  config TEXT NOT NULL,
  generated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  community TEXT NOT NULL,
  eligible INTEGER NOT NULL,
  coverage TEXT NOT NULL,
  identity_map TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE wrapped_snapshots (
  version TEXT NOT NULL REFERENCES wrapped_versions(id),
  driver TEXT NOT NULL,
  name TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  cup_alias TEXT,
  PRIMARY KEY (version,driver)
);

CREATE TABLE wrapped_jobs (
  version TEXT NOT NULL REFERENCES wrapped_versions(id),
  batch INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (version,batch)
);

CREATE TABLE wrapped_unlocks (
  year INTEGER NOT NULL REFERENCES wrapped_editions(year),
  driver TEXT NOT NULL,
  account TEXT NOT NULL REFERENCES member_accounts(id),
  slug TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  PRIMARY KEY (year,driver),
  UNIQUE (year,slug)
);
CREATE INDEX wrapped_unlock_account ON wrapped_unlocks(account,year);
CREATE INDEX wrapped_unlock_driver ON wrapped_unlocks(driver,year) WHERE visible=1;

CREATE TABLE wrapped_events (
  year INTEGER NOT NULL REFERENCES wrapped_editions(year),
  action TEXT NOT NULL,
  visitor TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (year,action,visitor,target)
);

CREATE TABLE wrapped_oauth_attribution (
  state_hash TEXT PRIMARY KEY REFERENCES member_oauth_states(state_hash) ON DELETE CASCADE,
  year INTEGER NOT NULL
);
