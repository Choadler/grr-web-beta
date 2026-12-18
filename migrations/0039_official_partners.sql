CREATE TABLE partners (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  image_ref TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  website TEXT NOT NULL,
  offer TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL CHECK (display_order >= 1),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX partners_public_order ON partners(active, display_order);

-- Guard the entire directory because moving or removing a tile also changes its neighbors.
CREATE TABLE partner_directory (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO partner_directory (id) VALUES (1);
CREATE TRIGGER partner_directory_revision BEFORE UPDATE OF revision ON partner_directory
WHEN NEW.revision <> OLD.revision + 1
BEGIN
  SELECT RAISE(ABORT, 'partner directory changed');
END;

-- Retired objects can be retried if R2 is temporarily unavailable after a D1 commit.
CREATE TABLE partner_retired_images (image_ref TEXT PRIMARY KEY NOT NULL);
CREATE TRIGGER partner_image_replaced AFTER UPDATE OF image_ref ON partners
WHEN OLD.image_ref LIKE 'partners/%' AND OLD.image_ref <> NEW.image_ref
BEGIN
  INSERT INTO partner_retired_images VALUES (OLD.image_ref);
END;
CREATE TRIGGER partner_image_deleted AFTER DELETE ON partners
WHEN OLD.image_ref LIKE 'partners/%'
BEGIN
  INSERT INTO partner_retired_images VALUES (OLD.image_ref);
END;

INSERT INTO partners (id, name, image_ref, description, website, offer, code, display_order, active)
VALUES ('simpatico', 'Simpatico Sim Shop', '/assets/simpatico/simpatico.png',
        'Grassroots Racing’s #1 league sponsor.', 'https://www.simpaticosims.com',
        '5% off at checkout', 'GRASSROOTS', 1, 1);
