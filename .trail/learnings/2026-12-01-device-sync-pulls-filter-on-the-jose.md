---
title: "Device sync pulls filter on the time the server received a row, not the device's edit time"
author: Jose
date: 2026-12-01
branch: main
cost: { minutes: 38, tokens: 505958 }
id: l-fdd31034
scope: repo
status: active
src: agent
touches:
  - apps/admin/middleware.ts
  - packages/clients/src/providers/garmin.test.ts
  - packages/db/src/db.test.ts
  - packages/db/src/db.ts
  - packages/types/src/types.ts
  - packages/db/src/types/index.ts
  - packages/clients/src/scripts/regenerate-laps.ts
---

## Decided
Pushed rows keep the device's updated_at so last-writer-wins still compares real edit times, but the server stamps server_updated_at when it receives them. Server pulls filter on the later of updated_at and server_updated_at. Filtering on updated_at alone lost offline edits: an edit made at 09:00 and pushed at 11:00 was older than a device's 10:00 pull cursor, so that device never received it.
insertActivity only writes laps to an activity that has none. Passing replaceLaps: true (the lap regeneration script) overwrites them, inside one transaction. Before this, every re-sync replaced laps, which wiped lap identifiers the user had edited. A Strava webhook for a run that came from COROS also replaced COROS's warm-up, rest and speed laps with Strava's generic laps, even though COROS laps are the preferred source.

## Tried and ruled out
Overwriting updated_at with server time on push: it breaks last-writer-wins, because a first (full) sync re-pushes every local row and would overwrite newer server edits with old copies.
Setting server_updated_at on every write path: about 20 places. Rows the server writes itself already carry a server-clock updated_at, which is why the filter takes the later of the two.

## Watch out
Local pushes still filter on updated_at (the device's own clock against its own cursor). Using server time there makes pulled rows bounce back and forth between devices whose clocks differ.
Changing the synced columns needs a CLOUD_SYNC_SCHEMA_VERSION bump, so an old server rejects a new desktop clearly and every device does one full sync.

In the code: packages/db/src/db.ts _changedAfter, pushSyncRows, _applySyncRows; packages/types/src/types.ts CLOUD_SYNC_SCHEMA_VERSION.
Lap backfill only targets activities with no laps, so it needs no flag. If you add a "refresh this activity" action that should update laps, pass replaceLaps: true there explicitly.

In the code: packages/db/src/db.ts _replaceActivityLaps; packages/db/src/types/index.ts IInsertActivityPayload.replaceLaps; packages/clients/src/scripts/regenerate-laps.ts.
