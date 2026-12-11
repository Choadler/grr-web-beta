-- Original imports and scored rows remain the baseline. Only decisions with a
-- classification effect need derived rows. All changes in one decision use D1 batch.
ALTER TABLE gt_events ADD COLUMN classification_official INTEGER NOT NULL DEFAULT 0 CHECK(classification_official IN (0,1));
ALTER TABLE gt_events ADD COLUMN classification_version INTEGER NOT NULL DEFAULT 0 CHECK(classification_version>=0);
UPDATE gt_events SET classification_official=1 WHERE EXISTS(SELECT 1 FROM gt_results r WHERE r.event_id=gt_events.id);

CREATE TABLE gt_steward_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), roster TEXT NOT NULL, announcements TEXT NOT NULL DEFAULT '{}',
 sponsor TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0)
);
INSERT INTO gt_steward_settings(id,roster) VALUES(1,'[{"name":"Blake Doyle","column":1,"active":true},{"name":"Jordan Carroll","column":1,"active":true},{"name":"Corey Knoedler","column":1,"active":true},{"name":"Tanner Prater","column":1,"active":true},{"name":"Peter Dunn","column":2,"active":true},{"name":"Colson Pelletier","column":2,"active":true},{"name":"Zac Merritt-Misale","column":2,"active":true}]');

CREATE TABLE gt_steward_decisions (
 id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES gt_events(id) ON DELETE RESTRICT,
 season_id TEXT NOT NULL REFERENCES gt_seasons(id), ticket TEXT NOT NULL COLLATE NOCASE UNIQUE,
 driver_key TEXT NOT NULL, class_key TEXT NOT NULL, kind TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('draft','published','amended','rescinded')),
 revision INTEGER NOT NULL DEFAULT 0, document TEXT NOT NULL, private_json TEXT NOT NULL DEFAULT '{}',
 updated_at TEXT NOT NULL, published_at TEXT
);
CREATE INDEX gt_decision_race ON gt_steward_decisions(event_id,status,updated_at DESC);
CREATE INDEX gt_decision_archive ON gt_steward_decisions(status,updated_at DESC);
CREATE INDEX gt_decision_season ON gt_steward_decisions(season_id,updated_at DESC);
CREATE INDEX gt_decision_driver ON gt_steward_decisions(driver_key,updated_at DESC);

CREATE TABLE gt_steward_versions (
 decision_id TEXT NOT NULL REFERENCES gt_steward_decisions(id), revision INTEGER NOT NULL,
 status TEXT NOT NULL, document TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(decision_id,revision)
);
CREATE TABLE gt_steward_audit (
 id INTEGER PRIMARY KEY, request_id TEXT UNIQUE, event_id TEXT REFERENCES gt_events(id) ON DELETE SET NULL,
 decision_id TEXT, action TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX gt_steward_public_revision ON gt_steward_audit(id) WHERE action IN ('publish','amend','rescind','official','reopen','import','reimport','correct_results','delete_results','rescore');
CREATE INDEX gt_steward_race_history ON gt_steward_audit(event_id,id DESC);
INSERT INTO gt_steward_audit(event_id,action,actor)
 SELECT id,'historical_finalization','migration:0038' FROM gt_events WHERE classification_official=1;
CREATE TABLE gt_steward_adjustments (
 result_id INTEGER PRIMARY KEY REFERENCES gt_results(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES gt_events(id), class_position INTEGER, overall_position INTEGER,
 finish_interval TEXT NOT NULL, status TEXT NOT NULL, pole INTEGER NOT NULL, fastest_lap INTEGER NOT NULL,
 base_points INTEGER NOT NULL, bonus_points INTEGER NOT NULL, deduction INTEGER NOT NULL CHECK(deduction>=0),
 time_seconds REAL NOT NULL CHECK(time_seconds>=0), total_points INTEGER NOT NULL
);
CREATE INDEX gt_adjustment_race ON gt_steward_adjustments(event_id);
CREATE VIEW gt_classified_results AS
SELECT r.id,r.import_id,r.season_id,r.event_id,r.customer_id,r.driver_name,r.original_driver_name,r.class_key,
 CASE WHEN a.result_id IS NULL THEN r.class_position ELSE a.class_position END AS class_position,
 CASE WHEN a.result_id IS NULL THEN r.overall_position ELSE a.overall_position END AS overall_position,
 r.start_position,coalesce(a.finish_interval,r.finish_interval) AS finish_interval,r.laps_completed,r.laps_led,r.incidents,
 coalesce(a.status,r.status) AS status,r.best_lap_time,coalesce(a.pole,r.pole) AS pole,
 coalesce(a.fastest_lap,r.fastest_lap) AS fastest_lap,r.team_name,r.car_name,
 coalesce(a.base_points,r.base_points) AS base_points,coalesce(a.bonus_points,r.bonus_points) AS bonus_points,
 r.penalty_points,coalesce(a.deduction,0) AS championship_deduction,coalesce(a.time_seconds,0) AS time_seconds,
 coalesce(a.total_points,r.total_points) AS total_points
FROM gt_display_results r LEFT JOIN gt_steward_adjustments a ON a.result_id=r.id;

CREATE TABLE gt_steward_deliveries (
 id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES gt_events(id), embed TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', error TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE INDEX gt_steward_delivery_race ON gt_steward_deliveries(event_id,updated_at DESC);
CREATE TABLE gt_steward_evidence (
 id TEXT PRIMARY KEY, decision_id TEXT NOT NULL REFERENCES gt_steward_decisions(id) ON DELETE RESTRICT,
 filename TEXT NOT NULL, mime TEXT NOT NULL, public INTEGER NOT NULL DEFAULT 0 CHECK(public IN(0,1))
);
CREATE INDEX gt_steward_evidence_decision ON gt_steward_evidence(decision_id);
CREATE TABLE gt_steward_appeals (
 id TEXT PRIMARY KEY, decision_id TEXT NOT NULL REFERENCES gt_steward_decisions(id),
 revision INTEGER NOT NULL, account_id TEXT REFERENCES member_accounts(id) ON DELETE SET NULL, statement TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', outcome TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
 UNIQUE(decision_id,revision,account_id)
);
CREATE INDEX gt_steward_appeal_queue ON gt_steward_appeals(status,created_at DESC);
CREATE TRIGGER gt_steward_appeal_version AFTER INSERT ON gt_steward_appeals BEGIN
 UPDATE gt_events SET classification_version=classification_version+1 WHERE id=(SELECT event_id FROM gt_steward_decisions WHERE id=new.decision_id);
END;
-- Freeze the normalized classification visible at rollout, then capture new
-- imports before any manual row correction or season-wide points edit.
CREATE TABLE gt_steward_original_rows (
 result_id INTEGER PRIMARY KEY, import_id TEXT NOT NULL, event_id TEXT NOT NULL, original TEXT NOT NULL
);
CREATE INDEX gt_steward_original_event ON gt_steward_original_rows(event_id,import_id);
INSERT INTO gt_steward_original_rows SELECT r.id,r.import_id,r.event_id,json_object('id',r.id,'eventId',r.event_id,'customerId',r.customer_id,'driver',r.driver_name,'classKey',r.class_key,'classPosition',r.class_position,'overallPosition',r.overall_position,'start',r.start_position,'interval',r.finish_interval,'laps',r.laps_completed,'lapsLed',r.laps_led,'incidents',r.incidents,'status',r.status,'bestLapTime',r.best_lap_time,'pole',r.pole,'fastestLap',r.fastest_lap,'team',r.team_name,'car',r.car_name,'racePoints',r.base_points,'bonus',r.bonus_points,'penalty',r.penalty_points,'total',r.total_points) FROM gt_results r;
CREATE TRIGGER gt_steward_freeze_result AFTER INSERT ON gt_results BEGIN
 INSERT INTO gt_steward_original_rows VALUES(new.id,new.import_id,new.event_id,json_object('id',new.id,'eventId',new.event_id,'customerId',new.customer_id,'driver',new.driver_name,'classKey',new.class_key,'classPosition',new.class_position,'overallPosition',new.overall_position,'start',new.start_position,'interval',new.finish_interval,'laps',new.laps_completed,'lapsLed',new.laps_led,'incidents',new.incidents,'status',new.status,'bestLapTime',new.best_lap_time,'pole',new.pole,'fastestLap',new.fastest_lap,'team',new.team_name,'car',new.car_name,'racePoints',new.base_points,'bonus',new.bonus_points,'penalty',new.penalty_points,'total',new.total_points));
END;
CREATE TABLE gt_steward_race_points (
 event_id TEXT PRIMARY KEY REFERENCES gt_events(id) ON DELETE CASCADE,config TEXT NOT NULL
);
INSERT INTO gt_steward_race_points SELECT e.id,p.config_json FROM gt_events e JOIN gt_format_points_configs p
 ON p.season_id=e.season_id AND p.format_key=e.race_format WHERE e.classification_official=1;
CREATE TABLE gt_steward_import_history (
 import_id TEXT PRIMARY KEY,event_id TEXT NOT NULL,source TEXT NOT NULL,archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER gt_steward_archive_import BEFORE DELETE ON gt_imports BEGIN
 INSERT OR IGNORE INTO gt_steward_import_history(import_id,event_id,source) VALUES(old.id,old.event_id,old.raw_json);
END;

-- Protect every administrative write path, including season rescoring and roster edits.
CREATE TRIGGER gt_protect_official_update BEFORE UPDATE ON gt_results
WHEN EXISTS(SELECT 1 FROM gt_events WHERE id=old.event_id AND classification_official=1)
 OR EXISTS(SELECT 1 FROM gt_steward_adjustments WHERE event_id=old.event_id)
BEGIN SELECT RAISE(ABORT,'Reopen classification and review the result correction in Stewarding'); END;
CREATE TRIGGER gt_protect_official_delete BEFORE DELETE ON gt_results
WHEN EXISTS(SELECT 1 FROM gt_events WHERE id=old.event_id AND classification_official=1)
BEGIN SELECT RAISE(ABORT,'Reopen classification before replacing results'); END;
CREATE TRIGGER gt_protect_official_insert BEFORE INSERT ON gt_results
WHEN EXISTS(SELECT 1 FROM gt_events WHERE id=new.event_id AND classification_official=1)
BEGIN SELECT RAISE(ABORT,'Reopen classification before adding results'); END;
CREATE TRIGGER gt_protect_event_delete BEFORE DELETE ON gt_events WHEN old.classification_official=1
BEGIN SELECT RAISE(ABORT,'Reopen classification before removing this event'); END;
CREATE TRIGGER gt_protect_event_change BEFORE UPDATE OF race_format,status,season_id ON gt_events
WHEN old.classification_official=1 AND (new.race_format<>old.race_format OR new.status<>old.status OR new.season_id<>old.season_id)
BEGIN SELECT RAISE(ABORT,'Reopen classification before changing a finalized event'); END;
CREATE TRIGGER gt_protect_decision_results BEFORE UPDATE OF status ON gt_events WHEN new.status='scheduled' AND EXISTS(
 SELECT 1 FROM gt_steward_decisions WHERE event_id=old.id)
BEGIN SELECT RAISE(ABORT,'Preserve stewarding decisions when replacing results'); END;
CREATE TRIGGER gt_steward_season_changed AFTER UPDATE OF drop_weeks,drop_start_round,is_complete,status ON gt_seasons
WHEN old.drop_weeks<>new.drop_weeks OR old.drop_start_round<>new.drop_start_round OR old.is_complete<>new.is_complete OR old.status<>new.status
BEGIN UPDATE gt_events SET classification_version=classification_version+1 WHERE season_id=new.id; END;
CREATE TRIGGER gt_steward_event_changed AFTER UPDATE OF race_format,round_number,status,race_date,track,track_config ON gt_events
BEGIN UPDATE gt_events SET classification_version=classification_version+1 WHERE id=new.id; END;
CREATE TRIGGER gt_steward_result_insert AFTER INSERT ON gt_results BEGIN
 UPDATE gt_events SET classification_version=classification_version+1 WHERE id=new.event_id;
END;
CREATE TRIGGER gt_steward_result_update AFTER UPDATE ON gt_results BEGIN
 UPDATE gt_events SET classification_version=classification_version+1 WHERE id=new.event_id;
END;
CREATE TRIGGER gt_steward_result_delete AFTER DELETE ON gt_results BEGIN
 UPDATE gt_events SET classification_version=classification_version+1 WHERE id=old.event_id;
END;
