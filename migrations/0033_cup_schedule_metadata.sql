ALTER TABLE cup_events ADD COLUMN source_missing INTEGER NOT NULL DEFAULT 0 CHECK (source_missing IN (0,1));
ALTER TABLE cup_events ADD COLUMN source_start_time TEXT;
ALTER TABLE cup_events ADD COLUMN source_distance TEXT;
ALTER TABLE cup_events ADD COLUMN source_chase INTEGER CHECK (source_chase IN (0,1));
ALTER TABLE cup_results ADD COLUMN car_number TEXT;

-- No event FK: a later SRH sync may remove an unrun placeholder. Keep its edits
-- attached to the original season and event ID for review in the admin panel.
CREATE TABLE cup_schedule_overrides (
  season_id TEXT NOT NULL REFERENCES cup_seasons(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  metadata TEXT NOT NULL CHECK (json_valid(metadata) AND json_type(metadata)='object'),
  logo_id TEXT UNIQUE,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT NOT NULL,
  revision TEXT NOT NULL,
  PRIMARY KEY (season_id,event_id)
);

CREATE VIEW cup_effective_events AS
SELECT e.*,
  COALESCE(json_extract(o.metadata,'$.eventName'),NULLIF(TRIM(e.event_name),''),NULLIF(TRIM(e.track),''),'Round ' || e.round_number) AS display_name,
  COALESCE(json_extract(o.metadata,'$.track'),e.track) AS display_track,
  CASE
    WHEN json_extract(o.metadata,'$.date')='' THEN NULL
    WHEN json_extract(o.metadata,'$.status')='postponed' AND json_type(o.metadata,'$.date') IS NULL THEN NULL
    ELSE COALESCE(json_extract(o.metadata,'$.date'),e.race_date)
  END AS display_date,
  COALESCE(json_extract(o.metadata,'$.time'),e.source_start_time,'20:00') AS display_time,
  COALESCE(json_extract(o.metadata,'$.distance'),e.source_distance,CASE WHEN e.scheduled_laps>0 THEN e.scheduled_laps || ' laps' END) AS display_distance,
  json_extract(o.metadata,'$.description') AS display_description,
  COALESCE(json_extract(o.metadata,'$.status'),'scheduled') AS display_status,
  o.logo_id
FROM cup_events e LEFT JOIN cup_schedule_overrides o ON o.season_id=e.season_id AND o.event_id=e.id;
