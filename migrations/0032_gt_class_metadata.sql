-- Extend existing season definitions in place, preserving every stored class
-- reference and all published scoring. Definitions retain their composite ID.
ALTER TABLE gt_season_classes ADD COLUMN vehicle_category TEXT
  CHECK (vehicle_category IN ('GT3', 'GTP'));
-- The admin mutation validates hexadecimal colors. D1 rejects GLOB in a
-- CHECK expression on an added column.
ALTER TABLE gt_season_classes ADD COLUMN color TEXT;

UPDATE gt_season_classes
SET vehicle_category = CASE class_key
  WHEN 'gt3-am' THEN 'GT3'
  WHEN 'gt3-pro' THEN 'GT3'
  WHEN 'gtp' THEN 'GTP'
END
WHERE class_key IN ('gt3-am', 'gt3-pro', 'gtp');
