-- A results reset may return a race to scheduled after its result rows have
-- been removed. Keep the guard for any status change while results remain.
DROP TRIGGER IF EXISTS gt_protect_decision_results;

CREATE TRIGGER gt_protect_decision_results
BEFORE UPDATE OF status ON gt_events
WHEN new.status='scheduled'
 AND EXISTS (SELECT 1 FROM gt_steward_decisions WHERE event_id=old.id)
 AND EXISTS (SELECT 1 FROM gt_results WHERE event_id=old.id)
BEGIN
 SELECT RAISE(ABORT,'Preserve stewarding decisions when replacing results');
END;
