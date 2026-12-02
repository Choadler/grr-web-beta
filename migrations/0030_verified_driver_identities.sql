CREATE TABLE verified_iracing_drivers (
  customer_id INTEGER PRIMARY KEY CHECK (customer_id > 0),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  cup_driver_key TEXT UNIQUE
);

-- GRR confirmed the official display name and Cup record for this customer ID.
INSERT INTO verified_iracing_drivers VALUES (492142, 'Nathan Palmer3', '82944');

CREATE VIEW gt_display_results AS
SELECT r.id,r.import_id,r.season_id,r.event_id,r.customer_id,
  coalesce(d.display_name,r.driver_name) AS driver_name,r.driver_name AS original_driver_name,
  r.class_key,r.class_position,r.overall_position,r.start_position,r.finish_interval,r.laps_completed,
  r.laps_led,r.incidents,r.status,r.best_lap_time,r.pole,r.fastest_lap,r.team_name,r.car_name,
  r.base_points,r.bonus_points,r.penalty_points,r.total_points
FROM gt_results r LEFT JOIN verified_iracing_drivers d ON d.customer_id=r.customer_id;

CREATE VIEW gt_display_assignments AS
SELECT r.id,r.season_id,r.customer_id,coalesce(d.display_name,r.driver_name) AS driver_name,
  r.class_key,r.team_name,r.car_name,r.updated_at,r.is_active
FROM gt_driver_assignments r LEFT JOIN verified_iracing_drivers d ON d.customer_id=r.customer_id;

CREATE VIEW member_display_driver_links AS
SELECT l.league,l.driver_key,l.account_id,coalesce(d.display_name,l.name) AS name,l.linked_at
FROM member_driver_links l LEFT JOIN verified_iracing_drivers d ON
  (l.league IN ('gt','indycar') AND l.driver_key=CAST(d.customer_id AS TEXT))
  OR (l.league='cup' AND l.driver_key=d.cup_driver_key);
