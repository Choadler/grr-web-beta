DROP TRIGGER IF EXISTS member_driver_customer_owner;
DROP TRIGGER IF EXISTS member_driver_account_customer;
DROP VIEW IF EXISTS member_display_driver_links;
-- These triggers reference member_driver_names while its checked league list is rebuilt.
DROP TRIGGER IF EXISTS member_names_cup_drivers_0;
DROP TRIGGER IF EXISTS member_names_cup_drivers_1;
DROP TRIGGER IF EXISTS member_names_gt_driver_assignments_0;
DROP TRIGGER IF EXISTS member_names_gt_driver_assignments_1;
DROP TRIGGER IF EXISTS member_names_gt_results_0;
DROP TRIGGER IF EXISTS member_names_gt_results_1;
DROP TRIGGER IF EXISTS member_names_indy_results_0;
DROP TRIGGER IF EXISTS member_names_indy_results_1;

CREATE TABLE member_driver_names_grrx_new (
  league TEXT NOT NULL CHECK (league IN ('cup','gt','indycar','grrx-rally')),
  driver_key TEXT NOT NULL,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL COLLATE NOCASE,
  normalized TEXT,
  PRIMARY KEY (league,driver_key,name_key)
);
INSERT INTO member_driver_names_grrx_new(league,driver_key,name,name_key,normalized)
  SELECT league,driver_key,name,name_key,normalized FROM member_driver_names;
DROP TABLE member_driver_names;
ALTER TABLE member_driver_names_grrx_new RENAME TO member_driver_names;
CREATE INDEX member_driver_names_search ON member_driver_names(name_key,league,driver_key);
CREATE INDEX member_driver_names_normalized ON member_driver_names(normalized,league,driver_key);
INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  SELECT 'grrx-rally',CAST(customer_id AS TEXT),driver_name,lower(trim(driver_name))
  FROM grrx_roster_entries WHERE customer_id>0;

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

CREATE TRIGGER member_names_grrx_roster_0 AFTER INSERT ON grrx_roster_entries
WHEN new.customer_id>0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('grrx-rally',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_grrx_roster_1 AFTER UPDATE OF customer_id,driver_name ON grrx_roster_entries
WHEN new.customer_id>0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('grrx-rally',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;

CREATE TABLE member_driver_links_grrx_new (
  league TEXT NOT NULL CHECK (league IN ('cup','gt','indycar','grrx-rally')),
  driver_key TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES member_accounts(id),
  name TEXT NOT NULL,
  linked_at INTEGER NOT NULL,
  PRIMARY KEY (league,driver_key),
  UNIQUE (account_id,league)
);
INSERT INTO member_driver_links_grrx_new(league,driver_key,account_id,name,linked_at)
  SELECT league,driver_key,account_id,name,linked_at FROM member_driver_links;
DROP TABLE member_driver_links;
ALTER TABLE member_driver_links_grrx_new RENAME TO member_driver_links;
CREATE INDEX member_driver_links_customer ON member_driver_links(driver_key) WHERE league IN ('gt','indycar','grrx-rally');
CREATE TRIGGER member_driver_customer_owner BEFORE INSERT ON member_driver_links
WHEN new.league IN ('gt','indycar','grrx-rally') AND EXISTS (
  SELECT 1 FROM member_driver_links WHERE league IN ('gt','indycar','grrx-rally') AND driver_key=new.driver_key AND account_id<>new.account_id
)
BEGIN SELECT RAISE(ABORT,'driver ownership conflict'); END;
CREATE TRIGGER member_driver_account_customer BEFORE INSERT ON member_driver_links
WHEN new.league IN ('gt','indycar','grrx-rally') AND EXISTS (
  SELECT 1 FROM member_driver_links WHERE league IN ('gt','indycar','grrx-rally') AND account_id=new.account_id AND driver_key<>new.driver_key
)
BEGIN SELECT RAISE(ABORT,'driver ownership conflict'); END;

CREATE VIEW member_display_driver_links AS
SELECT l.league,l.driver_key,l.account_id,coalesce(d.display_name,l.name) AS name,l.linked_at
FROM member_driver_links l LEFT JOIN verified_iracing_drivers d ON
  (l.league IN ('gt','indycar','grrx-rally') AND l.driver_key=CAST(d.customer_id AS TEXT))
  OR (l.league='cup' AND l.driver_key=d.cup_driver_key);

CREATE TABLE member_claims_grrx_new (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES member_accounts(id),
  league TEXT NOT NULL CHECK (league IN ('cup','gt','indycar','grrx-rally')),
  driver_key TEXT NOT NULL,
  name TEXT NOT NULL,
  explanation TEXT NOT NULL,
  dispute INTEGER NOT NULL CHECK (dispute IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','denied','withdrawn','revoked')),
  reason TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
INSERT INTO member_claims_grrx_new(id,account_id,league,driver_key,name,explanation,dispute,status,reason,created_at,reviewed_at)
  SELECT id,account_id,league,driver_key,name,explanation,dispute,status,reason,created_at,reviewed_at FROM member_claims;
DROP TABLE member_claims;
ALTER TABLE member_claims_grrx_new RENAME TO member_claims;
CREATE UNIQUE INDEX member_claims_pending ON member_claims(account_id,league) WHERE status='pending';
CREATE INDEX member_claims_account ON member_claims(account_id,created_at DESC);
CREATE INDEX member_claims_review ON member_claims(status,created_at DESC);
