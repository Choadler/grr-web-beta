# GT classification operations

Open **Admin → GT League → Penalties & Stewarding** and select a season and an imported race. Completed races at migration 0038 are official. New imports require manual finalization. Scheduled races have no public classification until results are published.

## Reviewing a decision

Select the participant from the imported race. Enter the ticket exactly as issued. Use **Penalty served during session** to record an existing iRacing or race-control penalty. **Time penalty** adds seconds to the imported finish. Compare the original, current and proposed classification and championship totals in Preview before submitting. A later edit, reimport or decision can invalidate a preview. Reopen the race with a reason before changing an official result. Amend or rescind the published ticket to correct it. Each published version remains available at its permanent document URL.

A championship points deduction follows the driver and the team recorded on that result. The driver’s deduction survives a dropped round. Existing GT team scoring continues to count the team’s race results. Disqualification removes that driver’s race points and bonus eligibility. Position points, pole, fastest lap and laps-led awards use the existing class and format rules among eligible drivers. An independent championship deduction survives the DSQ. A driver with no recorded team receives the individual deduction.

The importer retains the original JSON. The preview adds all active time penalties to the saved race classification. It uses verified race-start timing, overall finish intervals, or intervals from the same iRacing class clock. A car can drop behind a finisher on fewer laps when timed comparisons establish the change. An existing mixed-lap order is valid. Equal adjusted times retain race-day order. When the order follows from the recorded positions and penalty amounts alone, the preview can proceed without a measured gap.

For an incomplete historical source, a verified timing correction can be included in a replacement import. Include a top-level `grr_finish_timing` object with `reference: "race_start"`, `unit: "seconds"`, an identifiable `source` and `entries` containing numeric `customerId`, `laps` and `elapsed` for every car being compared. Preserve the iRacing source and the supporting timing evidence. The preview rejects ambiguous same-lap timing that could change positions, ambiguous identities and incompatible historical awards. Replacing an import retains its predecessor in the audit archive.

## Evidence, appeals and delivery

Uploaded screenshots start private. Public release is an explicit admin action. The archive serves released evidence only for published decisions in public seasons. My GRR uses existing verified iRacing identity links, including accounts claimed after publication. The GT appeal form uses the 24-hour filing window. Filing or resolving an appeal leaves the active decision in effect until a steward submits an amendment or rescission.

Discord switches start disabled. Configure them under steward settings. Check delivery history for errors. A failed or rate-limited delivery can be retried. For an uncertain response or a stalled delivery, check the channel before confirming a retry. Delivery retries operate only on the announcement. Existing published GRR Wrapped snapshots use their established editorial review and regeneration procedure following a historical change.

## Development and recovery

`node --test tests/gt-stewarding.test.mjs` runs the migrated database and actual Functions against isolated fixture races. `tests/browser/stewarding.mjs` exercises the built site at phone and desktop sizes. It uses a local database, a browser test session and intercepted same-origin requests. The plain Vite preview keeps its existing browser-local data. Use the full Pages build with a local D1 database, local R2 and the existing member login for persistent end-to-end stewarding development. Apply the repository migrations locally and configure the local member origin and Discord callback before using that stack. Keep development bindings separate from production.

Before release, confirm the intended Pages project and production D1 binding, obtain and record a D1 Time Travel bookmark and capture the current Pages deployment ID. Compare historical positions, bonuses, team and driver points, race counts and the public season payloads on both sides of the migration. Migration 0038 adds the stewarding tables, classification view, status fields and integrity guards.

For a UI or Function regression, correct forward when possible. If immediate rollback is necessary, pause GT administration first. Restore the previous known-good Pages deployment while retaining the migrated database, original rows, decisions and audit history. The older application reads the original GT classification. Keep GT writes paused until the reviewed forward fix is live and the public classifications match. Use the pre-migration D1 bookmark only for a confirmed database incident after assessing changes since the bookmark across all leagues, accounts and gallery metadata. Restoring the shared database affects those later writes. Preserve intervening data first, verify the restored state and reconcile any affected records before reopening administration.
