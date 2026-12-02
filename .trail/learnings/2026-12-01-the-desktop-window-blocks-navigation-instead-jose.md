---
title: The desktop window blocks navigation instead of hiding stored credentials from the page
author: Jose
date: 2026-12-01
branch: fix/audit-remaining
cost: { minutes: 18, tokens: 85704 }
id: l-59e202ba
scope: repo
status: active
src: agent
touches:
  - AGENTS.md
  - packages/db/vitest.config.ts
  - apps/api/README.md
  - apps/api/lib/auth.ts
---

## Decided
The main window refuses every will-navigate, so a dropped .html file or a plain link can no longer replace the app and inherit the IPC bridge, which can read stored provider credentials. In-app routing uses pushState, which never fires will-navigate.
An upload to another provider is checked against the source activity's start time (60 s tolerance). A "duplicate" answer that names a different workout now fails instead of linking the wrong activity.

## Tried and ruled out
Hiding *_CREDENTIALS values from STORE_GET: the credentials form reads them back to pre-fill and re-validate, so it would need a rework first.
Accepting folder settings only from the folder picker: folders can also be typed by hand on purpose, so that would remove a feature.

## Watch out
Anything that needs a real page load inside the window (an OAuth redirect in-window, for example) will be blocked; open it externally or allow that URL in the will-navigate handler.

In the code: apps/app/src/main/index.ts (will-navigate), packages/clients/src/providers/ProviderManager.ts uploadActivityFile (UPLOAD_MATCH_TOLERANCE_MS).
