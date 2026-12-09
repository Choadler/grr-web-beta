-- Preserve season-scoped identities and all original roster/team records.
CREATE TABLE gt_classes_next (
  season_id TEXT NOT NULL REFERENCES gt_seasons(id) ON DELETE CASCADE,
  class_key TEXT NOT NULL, label TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
  vehicle_category TEXT CHECK (vehicle_category IN ('GT3','GTP')), color TEXT,
  is_retired INTEGER NOT NULL DEFAULT 0 CHECK (is_retired IN (0,1)),
  PRIMARY KEY (season_id,class_key)
);
INSERT INTO gt_classes_next(season_id,class_key,label,sort_order,vehicle_category,color)
SELECT season_id,class_key,label,sort_order,vehicle_category,color FROM gt_season_classes;
DROP TABLE gt_season_classes;
ALTER TABLE gt_classes_next RENAME TO gt_season_classes;

CREATE TABLE gt_teams_next (
  id TEXT PRIMARY KEY, season_id TEXT NOT NULL REFERENCES gt_seasons(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL, class_key TEXT NOT NULL, car_name TEXT NOT NULL DEFAULT '',
  members_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(season_id,team_name,class_key),
  FOREIGN KEY (season_id,class_key) REFERENCES gt_season_classes(season_id,class_key)
);
INSERT INTO gt_teams_next SELECT id,season_id,team_name,class_key,car_name,members_json,created_at,updated_at FROM gt_teams;
DROP TABLE gt_teams;
ALTER TABLE gt_teams_next RENAME TO gt_teams;
CREATE INDEX idx_gt_teams_season ON gt_teams(season_id,class_key);

CREATE TABLE gt_assignments_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT, season_id TEXT NOT NULL REFERENCES gt_seasons(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL, driver_name TEXT NOT NULL, class_key TEXT NOT NULL,
  team_name TEXT NOT NULL DEFAULT '', car_name TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)), UNIQUE(season_id,customer_id,class_key),
  FOREIGN KEY (season_id,class_key) REFERENCES gt_season_classes(season_id,class_key)
);
INSERT INTO gt_assignments_next SELECT id,season_id,customer_id,driver_name,class_key,team_name,car_name,updated_at,is_active FROM gt_driver_assignments;
UPDATE sqlite_sequence SET seq=max(seq,coalesce((SELECT seq FROM sqlite_sequence WHERE name='gt_driver_assignments'),0))
WHERE name='gt_assignments_next';
DROP VIEW gt_display_assignments;
DROP TABLE gt_driver_assignments;
ALTER TABLE gt_assignments_next RENAME TO gt_driver_assignments;
CREATE INDEX idx_gt_assignments_season ON gt_driver_assignments(season_id,class_key);
CREATE UNIQUE INDEX idx_gt_assignments_active_driver ON gt_driver_assignments(season_id,customer_id) WHERE is_active=1;
CREATE VIEW gt_display_assignments AS
SELECT r.id,r.season_id,r.customer_id,coalesce(d.display_name,r.driver_name) AS driver_name,
  r.class_key,r.team_name,r.car_name,r.updated_at,r.is_active
FROM gt_driver_assignments r LEFT JOIN verified_iracing_drivers d ON d.customer_id=r.customer_id;
CREATE TRIGGER member_names_gt_driver_assignments_0 AFTER INSERT ON gt_driver_assignments WHEN new.customer_id>0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('gt',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;
CREATE TRIGGER member_names_gt_driver_assignments_1 AFTER UPDATE OF customer_id,driver_name ON gt_driver_assignments WHEN new.customer_id>0
BEGIN
  INSERT OR IGNORE INTO member_driver_names(league,driver_key,name,name_key)
  VALUES ('gt',CAST(new.customer_id AS TEXT),new.driver_name,lower(trim(new.driver_name)));
END;

-- Retired classes with published results remain visible in historical tables.
CREATE VIEW gt_public_classes AS
SELECT c.* FROM gt_season_classes c WHERE c.is_retired=0 OR EXISTS (
  SELECT 1 FROM gt_results r WHERE r.season_id=c.season_id AND r.class_key=c.class_key
);

-- The final statement in the reassignment batch rolls back all moves if the roster or season changed.
CREATE TRIGGER gt_check_retirement BEFORE UPDATE OF is_retired ON gt_season_classes WHEN new.is_retired=1
BEGIN
  SELECT CASE WHEN old.is_retired=1 OR EXISTS (SELECT 1 FROM gt_seasons s WHERE s.id=old.season_id AND (s.is_complete=1 OR s.status='archived'))
    THEN RAISE(ABORT,'GT class is locked') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM gt_driver_assignments WHERE season_id=old.season_id AND class_key=old.class_key AND is_active=1)
    OR EXISTS (SELECT 1 FROM gt_teams WHERE season_id=old.season_id AND class_key=old.class_key)
    THEN RAISE(ABORT,'GT class still has drivers or teams') END;
END;
CREATE TRIGGER gt_driver_assignments_open_class_0 BEFORE INSERT ON gt_driver_assignments
WHEN new.is_active=1 AND NOT EXISTS (
  SELECT 1 FROM gt_season_classes WHERE season_id=new.season_id AND class_key=new.class_key AND is_retired=0
)
BEGIN
  SELECT RAISE(ABORT,'Choose a current class in this season');
END;
CREATE TRIGGER gt_driver_assignments_open_class_1 BEFORE UPDATE OF is_active,season_id,class_key ON gt_driver_assignments
WHEN new.is_active=1 AND NOT EXISTS (
  SELECT 1 FROM gt_season_classes WHERE season_id=new.season_id AND class_key=new.class_key AND is_retired=0
)
BEGIN
  SELECT RAISE(ABORT,'Choose a current class in this season');
END;
CREATE TRIGGER gt_teams_open_class_0 BEFORE INSERT ON gt_teams
WHEN 1 AND NOT EXISTS (
  SELECT 1 FROM gt_season_classes WHERE season_id=new.season_id AND class_key=new.class_key AND is_retired=0
)
BEGIN
  SELECT RAISE(ABORT,'Choose a current class in this season');
END;
CREATE TRIGGER gt_teams_open_class_1 BEFORE UPDATE OF season_id,class_key ON gt_teams
WHEN 1 AND NOT EXISTS (
  SELECT 1 FROM gt_season_classes WHERE season_id=new.season_id AND class_key=new.class_key AND is_retired=0
)
BEGIN
  SELECT RAISE(ABORT,'Choose a current class in this season');
END;
CREATE TRIGGER gt_results_open_class_0 BEFORE INSERT ON gt_results
WHEN 1 AND NOT EXISTS (
  SELECT 1 FROM gt_season_classes WHERE season_id=new.season_id AND class_key=new.class_key AND is_retired=0
)
BEGIN
  SELECT RAISE(ABORT,'Choose a current class in this season');
END;
CREATE TRIGGER gt_results_open_class_1 BEFORE UPDATE OF season_id,class_key ON gt_results
WHEN 1 AND (new.season_id<>old.season_id OR new.class_key<>old.class_key) AND NOT EXISTS (
  SELECT 1 FROM gt_season_classes WHERE season_id=new.season_id AND class_key=new.class_key AND is_retired=0
)
BEGIN
  SELECT RAISE(ABORT,'Choose a current class in this season');
END;
