ALTER TABLE member_accounts ADD COLUMN racing_profile TEXT
  CHECK (racing_profile IS NULL OR (json_valid(racing_profile) AND json_type(racing_profile) = 'object'));
