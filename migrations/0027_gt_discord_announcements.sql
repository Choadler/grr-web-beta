CREATE TABLE gt_discord_publication_baseline (
  event_id TEXT PRIMARY KEY
);

INSERT INTO gt_discord_publication_baseline (event_id)
SELECT id FROM gt_events WHERE status = 'completed'
UNION SELECT event_id FROM gt_imports
UNION SELECT event_id FROM gt_results;

CREATE TABLE gt_discord_announcements (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  season_id TEXT NOT NULL,
  race_label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('results', 'standings')),
  trigger_source TEXT NOT NULL CHECK (trigger_source IN ('automatic', 'manual')),
  actor TEXT,
  retry_actor TEXT,
  retried_at INTEGER,
  depends_on TEXT REFERENCES gt_discord_announcements(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'uncertain')),
  embed_json TEXT,
  message_id TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  next_at INTEGER NOT NULL DEFAULT (unixepoch()),
  claimed_at INTEGER,
  sent_at INTEGER,
  UNIQUE (group_id, kind)
);

CREATE UNIQUE INDEX idx_gt_discord_auto_event ON gt_discord_announcements(event_id, kind)
  WHERE trigger_source = 'automatic';
CREATE INDEX idx_gt_discord_pending ON gt_discord_announcements(next_at, id) WHERE status = 'pending';
CREATE INDEX idx_gt_discord_sending ON gt_discord_announcements(claimed_at) WHERE status = 'sending';
CREATE INDEX idx_gt_discord_history ON gt_discord_announcements(created_at DESC, id DESC);
CREATE INDEX idx_gt_discord_manual_actor ON gt_discord_announcements(actor, created_at)
  WHERE trigger_source = 'manual';
CREATE INDEX idx_gt_discord_retry_actor ON gt_discord_announcements(retry_actor, retried_at);

CREATE TABLE gt_discord_webhook_pause (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  until_at INTEGER NOT NULL
);
