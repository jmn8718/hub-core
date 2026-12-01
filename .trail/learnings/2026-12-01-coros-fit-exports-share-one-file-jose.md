---
title: "COROS FIT exports share one file_id when synced together, so Garmin flags them as duplicates"
author: Jose
date: 2026-12-01
branch: main
cost: { minutes: 3, tokens: 24393 }
id: l-0e58fade
scope: repo
status: active
src: agent
touches:
  - packages/clients/src/utils/fitFileId.ts
  - packages/clients/src/providers/coros.ts
---

## Decided
COROS writes every exported FIT file with serial 0 and file_id.time_created set to the export time, not the activity time. Activities synced in the same second get byte-identical file_ids, and Garmin's upload dedupe (which keys on file_id) rejects the later ones as "duplicate", returning the earlier activity's id. We rewrite time_created to the session start_time on download and recompute the file CRC.

## Watch out
Garmin's duplicate response is accepted as success by GarminClient.uploadActivity (it returns the matched id), so a false duplicate silently links the wrong Garmin activity.
FIT files already downloaded before the fix keep the bad file_id; re-download them.

In the code: packages/clients/src/utils/fitFileId.ts (makeFitFileIdUnique), called in downloadFileToPath in packages/clients/src/providers/coros.ts.
