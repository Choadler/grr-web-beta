CREATE TABLE member_accounts (
  id TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  display_name TEXT,
  nickname TEXT,
  avatar TEXT,
  roles TEXT NOT NULL DEFAULT '[]',
  membership TEXT NOT NULL DEFAULT 'member' CHECK (membership IN ('member','former')),
  verified_at INTEGER NOT NULL,
  next_sync INTEGER NOT NULL DEFAULT 0,
  oauth_cipher TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  permission TEXT NOT NULL DEFAULT 'user' CHECK (permission IN ('user','admin','super')),
  deletion_requested INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX member_accounts_username ON member_accounts(username COLLATE NOCASE, id);
CREATE INDEX member_accounts_oauth_cleanup ON member_accounts(verified_at) WHERE oauth_cipher IS NOT NULL;
CREATE TABLE member_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES member_accounts(id) ON DELETE CASCADE,
  audience TEXT NOT NULL CHECK (audience IN ('member','admin')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX member_sessions_account ON member_sessions(account_id);
CREATE INDEX member_sessions_expiry ON member_sessions(expires_at);
CREATE TABLE member_oauth_states (
  state_hash TEXT PRIMARY KEY,
  browser_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  origin TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX member_oauth_states_expiry ON member_oauth_states(expires_at);
CREATE TABLE member_limits (
  key TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX member_limits_expiry ON member_limits(expires_at);
CREATE TABLE member_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE member_driver_names (
  league TEXT NOT NULL CHECK (league IN ('cup','gt','indycar')),
  driver_key TEXT NOT NULL,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL COLLATE NOCASE,
  normalized TEXT,
  PRIMARY KEY (league,driver_key,name_key)
);
CREATE INDEX member_driver_names_search ON member_driver_names(name_key, league, driver_key);
CREATE INDEX member_driver_names_normalized ON member_driver_names(normalized,league,driver_key);
INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  SELECT 'cup',CAST(srh_driver_id AS TEXT),display_name,lower(trim(display_name)) FROM cup_drivers;
INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  SELECT 'gt',CAST(customer_id AS TEXT),driver_name,lower(trim(driver_name)) FROM gt_results WHERE customer_id > 0;
INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  SELECT 'gt',CAST(customer_id AS TEXT),driver_name,lower(trim(driver_name)) FROM gt_driver_assignments WHERE customer_id > 0;
INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  SELECT 'indycar',CAST(customer_id AS TEXT),driver_name,lower(trim(driver_name)) FROM indy_results WHERE customer_id > 0;
CREATE TRIGGER member_names_cup_drivers_0 AFTER INSERT ON cup_drivers
WHEN new.srh_driver_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('cup',CAST(new.srh_driver_id AS TEXT),new.display_name,lower(trim(new.display_name)));
END;
CREATE TRIGGER member_names_cup_drivers_1 AFTER UPDATE OF srh_driver_id,display_name ON cup_drivers
WHEN new.srh_driver_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('cup',CAST(new.srh_driver_id AS TEXT),new.display_name,lower(trim(new.display_name)));
END;
CREATE TRIGGER member_names_gt_driver_assignments_0 AFTER INSERT ON gt_driver_assignments
WHEN new.customer_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('gt',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_gt_driver_assignments_1 AFTER UPDATE OF customer_id,driver_name ON gt_driver_assignments
WHEN new.customer_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('gt',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_gt_results_0 AFTER INSERT ON gt_results
WHEN new.customer_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('gt',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_gt_results_1 AFTER UPDATE OF customer_id,driver_name ON gt_results
WHEN new.customer_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('gt',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_indy_results_0 AFTER INSERT ON indy_results
WHEN new.customer_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('indycar',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_indy_results_1 AFTER UPDATE OF customer_id,driver_name ON indy_results
WHEN new.customer_id > 0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('indycar',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;

CREATE TABLE member_driver_links (
  league TEXT NOT NULL CHECK (league IN ('cup','gt','indycar')),
  driver_key TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES member_accounts(id),
  name TEXT NOT NULL,
  linked_at INTEGER NOT NULL,
  PRIMARY KEY (league,driver_key),
  UNIQUE (account_id,league)
);
CREATE INDEX member_driver_links_customer ON member_driver_links(driver_key) WHERE league IN ('gt','indycar');
CREATE TRIGGER member_driver_customer_owner BEFORE INSERT ON member_driver_links
WHEN new.league IN ('gt','indycar') AND EXISTS (
  SELECT 1 FROM member_driver_links WHERE league IN ('gt','indycar') AND driver_key=new.driver_key AND account_id<>new.account_id
)
BEGIN SELECT RAISE(ABORT,'driver ownership conflict'); END;
CREATE TRIGGER member_driver_account_customer BEFORE INSERT ON member_driver_links
WHEN new.league IN ('gt','indycar') AND EXISTS (
  SELECT 1 FROM member_driver_links WHERE league IN ('gt','indycar') AND account_id=new.account_id AND driver_key<>new.driver_key
)
BEGIN SELECT RAISE(ABORT,'driver ownership conflict'); END;
CREATE TRIGGER member_last_super_permission BEFORE UPDATE OF permission,status,deletion_requested,membership ON member_accounts
WHEN old.permission='super' AND old.status='active' AND old.deletion_requested IS NULL
  AND (new.permission<>'super' OR new.status<>'active' OR new.deletion_requested IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM member_accounts WHERE id<>old.id AND permission='super' AND status='active'
      AND membership='member' AND deletion_requested IS NULL
  )
BEGIN SELECT RAISE(ABORT,'last operational super admin'); END;
CREATE TABLE member_claims (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES member_accounts(id),
  league TEXT NOT NULL CHECK (league IN ('cup','gt','indycar')),
  driver_key TEXT NOT NULL,
  name TEXT NOT NULL,
  explanation TEXT NOT NULL,
  dispute INTEGER NOT NULL CHECK (dispute IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','denied','withdrawn','revoked')),
  reason TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
CREATE UNIQUE INDEX member_claims_pending ON member_claims(account_id,league) WHERE status='pending';
CREATE INDEX member_claims_account ON member_claims(account_id,created_at DESC);
CREATE INDEX member_claims_review ON member_claims(status,created_at DESC);
CREATE TABLE member_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT,
  subject_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX member_audit_subject_action ON member_audit(subject_id,action,id DESC);
