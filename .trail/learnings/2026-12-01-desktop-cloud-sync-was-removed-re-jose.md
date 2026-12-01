---
title: Desktop cloud sync was removed; re-syncs keep existing laps; nothing is deployed on Vercel
author: Jose
date: 2026-12-01
branch: main
cost: { minutes: 16, tokens: 100706 }
id: l-856e1514
scope: repo
status: active
replaces: l-fdd31034
src: agent
touches:
  - apps/api/lib/queue.ts
---

## Decided
Desktop cloud sync (push/pull through the API) was removed on 2026-12-01, both sides: the desktop sync page, settings section, IPC handlers and channels, cloud sign-in, the API /api/sync/* routes, the db push/pull/export/apply methods, and the sync_state and sync_sessions tables. The API is no longer hosted (every Vercel project was deleted), so sync could not work anyway. The desktop app keeps its local SQLite database only.
The desktop app no longer manages Strava webhook subscriptions: that needed a cloud session, so the section renders nothing on desktop and the webapp keeps it.
Rows still carry user_id, updated_at and deleted_at. Soft delete uses deleted_at. user_id is now only set when a caller passes it; server writes no longer stamp the last-synced user.
A provider re-sync never overwrites an activity's existing laps unless replaceLaps is passed (the lap regeneration script does). That keeps lap edits, and keeps COROS laps when the same run arrives later from Strava.

## Tried and ruled out
Keeping the sync tables unused: dropped instead, at the user's request, with migrations in both schema trees. A server_updated_at column added earlier the same day to fix offline edits being skipped in delta pulls was dropped with them.

## Watch out
The API still uses Vercel Queue for Strava webhook jobs, and the webapp points at the old vercel.app API host. Both need updating once the API is hosted again.
If sync ever comes back: delta pulls must filter on when the server received a row, not the device's edit time, or offline edits are skipped.

In the code: packages/db/drizzle/0016_*.sql and drizzle-postgres/0008_*.sql drop the tables and column; apps/api/lib/queue.ts (@vercel/queue).
