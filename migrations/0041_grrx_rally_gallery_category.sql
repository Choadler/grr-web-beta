CREATE TABLE gallery_photos_grrx_new (
  id TEXT PRIMARY KEY,
  photographer_name TEXT NOT NULL,
  league TEXT NOT NULL CHECK (league IN ('cup', 'gt', 'indycar', 'grrx-rally')),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT,
  reviewed_by TEXT,
  showcase_enabled INTEGER NOT NULL DEFAULT 1 CHECK (showcase_enabled IN (0, 1)),
  optimized_object_key TEXT,
  optimized_file_size INTEGER,
  thumbnail_object_key TEXT,
  thumbnail_file_size INTEGER,
  submission_batch_id TEXT,
  submission_batch_index INTEGER
);

INSERT INTO gallery_photos_grrx_new (
  id,photographer_name,league,object_key,content_type,file_size,status,submitted_at,reviewed_at,reviewed_by,showcase_enabled,
  optimized_object_key,optimized_file_size,thumbnail_object_key,thumbnail_file_size,submission_batch_id,submission_batch_index
)
SELECT id,photographer_name,league,object_key,content_type,file_size,status,submitted_at,reviewed_at,reviewed_by,showcase_enabled,
  optimized_object_key,optimized_file_size,thumbnail_object_key,thumbnail_file_size,submission_batch_id,submission_batch_index
FROM gallery_photos;

DROP TABLE gallery_photos;
ALTER TABLE gallery_photos_grrx_new RENAME TO gallery_photos;

CREATE INDEX IF NOT EXISTS idx_gallery_photos_public
  ON gallery_photos(status, league, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_gallery_photos_moderation
  ON gallery_photos(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_gallery_photos_showcase
  ON gallery_photos(status, showcase_enabled, league, submitted_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gallery_submission_batch_photo
  ON gallery_photos(submission_batch_id, submission_batch_index)
  WHERE submission_batch_id IS NOT NULL;
