---
title: "Sync outcomes go to a local import log, and gear auto-assign is one rule stored on each gear"
author: Jose
date: 2026-12-02
branch: feat/import-log-gear-rules
cost: { minutes: 35, tokens: 221064 }
id: l-7ac4f022
scope: repo
status: active
src: agent
touches:
  - apps/api/lib/providers.ts
  - apps/app/src/main/client.ts
  - apps/app/src/main/index.ts
  - apps/app/src/main/ipc/index.ts
  - apps/app/src/main/storage.ts
  - packages/app/package.json
  - packages/clients/package.json
  - packages/clients/src/providers/ProviderManager.test.ts
---

## Decided
- Every decision a sync or upload makes about a provider activity is written to the `import_log` table: added, linked (matched an existing activity), skipped (matches a deleted activity, or a stored provider row with no link), refused (upload the target matched to a different workout) and failed (insert error during bulk sync). The provider page lists the last 100.
- A re-sync of an activity that is already linked is not logged, so routine syncs do not flood the log.
- Gear auto-assign is two columns on `gears` (`auto_assign_type`, `auto_assign_device`), one rule per gear, edited through the existing editGear path. A separate rules table needed three new client methods for each of five clients; one rule per gear covers "this bike gets COROS rides, this shoe gets runs".
- Rules apply only to newly added activities, and only when the provider did not already set a gear. A rule naming a device (matched case-insensitively against manufacturer + device) wins over a type-only rule; ties go to the oldest gear (uuidv7 id order). Retired gear (date_end set) is ignored.

## Watch out
- Auto-assign links gear locally only (Db.linkActivityGear); it does not push the gear to Strava or Garmin like ProviderManager.linkGear does.
- The import log has no pruning; it grows by one row per new or refused or failed activity.

In the code: Db.insertActivity, Db._autoAssignGear, Db.logImport/getImportLog (packages/db/src/db.ts); ProviderManager.sync and uploadActivityFile; ImportLogSection.tsx; the gear card's auto-assign controls.
