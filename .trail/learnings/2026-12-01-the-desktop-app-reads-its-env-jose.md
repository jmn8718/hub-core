---
title: The desktop app reads its .env from the app folder and needs the shared packages built before it starts
author: Jose
date: 2026-12-01
branch: fix/coros-fit-file-id
cost: { minutes: 2, tokens: 6803 }
id: l-d9abd2e8
scope: repo
status: active
replaces: l-5fcbab3f
src: agent
touches:
  - apps/app/electron.vite.config.ts
  - packages/clients/src/scripts/shared.ts
  - packages/db/src/scripts/dump-postgres-to-local.ts
---

## Decided
The env file lives in apps/app/.env, the only folder electron-vite reads (its config sets no envDir). The repo root .env is a symlink to it, because the clients and db scripts load ../../../../.env from the root.

## Tried and ruled out
Keeping .env at the root and running `source .env` before `pnpm dev`: zsh fails with a parse error when a value contains an unquoted `&`. Node's --env-file loader worked but became unnecessary once the file moved.

## Watch out
On a fresh checkout the first `pnpm dev` fails with `Failed to resolve entry for package "@repo/types"` because workspace packages export from dist/, which isn't built yet.
The app uses the built dist/ of shared packages, so rebuild them (for example the clients package) before restarting to pick up changes.

In the code:
- build deps: `pnpm turbo run build --filter=app^...`
- launch: `pnpm --dir apps/app dev`
- config: apps/app/electron.vite.config.ts; root-path readers: packages/clients/src/scripts/shared.ts, packages/db/src/scripts/dump-postgres-to-local.ts
