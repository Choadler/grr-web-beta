-- SimRacerHub seasons 27909 and 28581 publish the iRacing custid for each
-- Cup driver_id. These pairs also have separate iRacing records in GRR.
WITH reviewed(customer, name, cup) AS (VALUES
  (864972,'Jacob Jung','84400'),
  (939752,'Caleb Uberman Tipton','89819'),
  (785762,'Gordon Bleu','90139'),
  (780834,'Zachary Brooker','98395'),
  (916739,'Stewart Harding Walker','100056'),
  (745236,'Matt Gauthier','110815'),
  (971267,'Taylor Mahon','110817'),
  (1100379,'Justin Marino2','112063'),
  (1194760,'Aaron M Blackburn','114491'),
  (1160194,'Richard Myers3','115093'),
  (1087379,'Nathen Lukac','115117'),
  (631896,'Giancarlo Moneti Schliemann','115827'),
  (718411,'Corey Godwin','123982'),
  (1194326,'Brian Smith61','132319'),
  (594723,'Josh L Stoltz','65019'),
  (768189,'Reyson Pimentel','86389'),
  (842692,'Kaden M Seevers','92406'),
  (853600,'Alex M Rogers','97603'),
  (934053,'Logan Mullins','102173'),
  (1060686,'Zachary Kress','102786'),
  (622324,'Anthony Flores4','109256')
)
INSERT INTO verified_iracing_drivers(customer_id,display_name,cup_driver_key)
SELECT customer,name,cup FROM reviewed
WHERE EXISTS (SELECT 1 FROM member_driver_names n WHERE n.league='cup' AND n.driver_key=reviewed.cup)
  AND EXISTS (SELECT 1 FROM member_driver_names n WHERE n.league IN ('gt','indycar') AND n.driver_key=CAST(reviewed.customer AS TEXT))
  AND (SELECT count(DISTINCT l.account_id) FROM member_driver_links l
    WHERE (l.league='cup' AND l.driver_key=reviewed.cup)
       OR (l.league IN ('gt','indycar') AND l.driver_key=CAST(reviewed.customer AS TEXT))) <= 1
  AND NOT EXISTS (SELECT 1 FROM verified_iracing_drivers v WHERE v.cup_driver_key=reviewed.cup AND v.customer_id<>reviewed.customer)
ON CONFLICT(customer_id) DO UPDATE SET cup_driver_key=excluded.cup_driver_key
WHERE verified_iracing_drivers.cup_driver_key IS NULL;

CREATE TRIGGER member_driver_verified_cup_owner
BEFORE INSERT ON member_driver_links
WHEN EXISTS (
  SELECT 1 FROM verified_iracing_drivers v JOIN member_driver_links existing
    ON existing.account_id<>new.account_id
  WHERE (new.league='cup' AND new.driver_key=v.cup_driver_key
      AND existing.league IN ('gt','indycar') AND existing.driver_key=CAST(v.customer_id AS TEXT))
    OR (new.league IN ('gt','indycar') AND new.driver_key=CAST(v.customer_id AS TEXT)
      AND existing.league='cup' AND existing.driver_key=v.cup_driver_key)
)
BEGIN SELECT RAISE(ABORT,'driver ownership conflict'); END;
