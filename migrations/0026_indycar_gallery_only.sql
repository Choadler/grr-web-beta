-- Gallery Only is independent of the league's operational status.
UPDATE gallery_photos SET showcase_enabled = 0
WHERE league = 'indycar' AND showcase_enabled = 1;
