---
title: The desktop app ignores the root .env and needs the shared packages built before it starts
author: Jose
date: 2026-12-01
branch: fix/coros-fit-file-id
cost: { minutes: 7, tokens: 14736 }
id: l-5fcbab3f
scope: repo
status: active
src: agent
touches:
  - packages/clients/src/providers/coros.ts
  - packages/clients/src/utils/fitFileId.test.ts
  - packages/clients/src/utils/fitFileId.ts
  - apps/app/electron.vite.config.ts
---

## Decided
Start the desktop app with Node's env-file loader so it gets the root .env, after building the workspace packages it depends on.

## Tried and ruled out
Running `source .env` before `pnpm dev`: it fails with a parse error when a value contains an unquoted `&`, which Node's --env-file parser handles.

## Watch out
electron-vite only reads .env files in apps/app, not the repo root (its config sets no envDir).
On a fresh checkout the first `pnpm dev` fails with `Failed to resolve entry for package "@repo/types"` because workspace packages export from dist/, which isn't built yet.
The app uses the built dist/ of shared packages, so rebuild them (for example the clients package) before restarting to pick up changes.

In the code:
- build deps: `pnpm turbo run build --filter=app^...`
- launch from apps/app: `node --env-file=../../.env -e "process.exit(require('child_process').spawnSync('pnpm',['dev'],{stdio:'inherit'}).status)"`
- config: apps/app/electron.vite.config.ts
