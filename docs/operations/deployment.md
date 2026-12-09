# Deployment and migration

## Release layanan siswa — 9 Desember 2026

Source server `30fe1328875fa7fb83b711277d3a59c3fd805972`, image aktif `sha256:87d6a52c5d7f653e982c5b3c0e5c4cd6b37156c69358ef920162eb9be60c0e8c`. Rilis ini memakai image Linux immutable yang diuji, Git bundle incremental dari baseline 06310e5, backup database terverifikasi dan restore drill pada container tanpa jaringan. Aktivasi hanya app melalui deploy.yaml, overlay media/WhatsApp dan `/etc/sismepda/student-access-release.yaml` (image `sismepda:30fe1328875fa7fb83b711277d3a59c3fd805972`). `up --no-build --no-deps app` mempertahankan database dan worker existing. Tidak ada migrasi, seed atau restore produksi. Backup: `/var/backups/sismepda/student-access-20261209T023302Z`. Image rollback dipertahankan sebagai `sismepda:before-students-06310e5ed976`; metadata root-only berada di `/var/lib/sismepda/operator-students/20261209-student-access/backend-release-result.json`.

Operator `scripts/provision-student-accounts.mjs` dijalankan terpisah setelah SELARAS/SIPINTAR aktif, memakai manifest sumber dan database produksi yang diverifikasi. Hasil: 835 akun aktif, 834 dibuat dan satu diperbarui; nol siswa aktif tanpa akun dan nol role tambahan selain siswa. Role siswa mendapat tepat tiga permission menstruasi own yang sudah ada. Sandi awal DDMMYY disimpan bcrypt cost 12; autentikasi produksi laki-laki/perempuan di kedua aplikasi lulus, termasuk penolakan ID asing dan menu petugas. Backup batch: `/var/backups/sismepda/student-account-batch-20261209T023709Z`. Rincian kebijakan ada di fitur Siswa; bukti root-only `student-accounts-result.json` dan `student-production-smoke.json` tidak menyimpan sandi. Plan tanggal lahir sementara di server dibuang setelah verifikasi.

## Live production topology (SMPN 2 Blitar)

The running deployment does **not** use `compose.yaml` + `compose.edge.yaml`. Those files target shared `edge`/`sismepda-dashboard_internal` networks that do not exist on this host; running them would build a second, parallel stack. Verify against the live host before every deployment rather than trusting checked-in topology.

| Item | Live value |
| --- | --- |
| SSH alias | `smpn2` |
| App directory | `/srv/apps/sismepda` |
| Compose file | `/srv/apps/sismepda/deploy.yaml` (untracked, host-specific, **not in Git**) |
| Env file | `/etc/sismepda/sismepda.env` (outside the repo, survives `git` operations) |
| Compose project | `sismepda` — containers `sismepda-app-1`, `sismepda-db-1` |
| Database | `sismepda` on `postgres:17.10-alpine`, user `sismepda` |
| App binding | `127.0.0.1:3001` |
| TLS / routing | **host-level Caddy** (`/etc/caddy/sites-enabled/`), not a container |
| Public URL | `https://app.smpn2blitar.sch.id` |

Because `deploy.yaml` and the env file live outside Git, `git` updates never restore them; treat them as server state and back them up with the database.

Every production command therefore takes the form:

```bash
cd /srv/apps/sismepda
docker compose -f deploy.yaml --env-file /etc/sismepda/sismepda.env <subcommand>
```

### Node.js runtime security updates

All four Dockerfile stages pin `node:24.22.1-bookworm-slim` to the same image
digest. This is the October 21, 2026 security release. Future Node security
updates require changing the version and digest in every stage and rebuilding
both `app` and `whatsapp-worker`; the worker uses `migrator`, not `runner`.
Verify `node -v` inside both replacement containers after activation.

A runtime-only update must retain the existing PostgreSQL bind mount, media
volume, and WhatsApp session volume. Take a verified database/media backup and
a protected session backup before activation, and retain the previous image
identities for recovery. Do not run a seed, reset, or database restore for a
Node version change. The normal deploy migration gate should report no pending
migration when only the Dockerfile and documentation changed.

### Git-tracked overlays

Two overlays live in Git and reach production through the `git merge --ff-only`
the deploy flow already performs. They exist so that services and volumes are
reviewed and tested in the repo instead of being hand-edited into the host's
`deploy.yaml`:

| Overlay | Adds |
| --- | --- |
| `compose.media.yaml` | `MEDIA_STORAGE_ROOT` + volume `sismepda_media_data` |
| `compose.whatsapp.yaml` | service `whatsapp-worker` + volume `sismepda_whatsapp_session` + network `sismepda_whatsapp_egress` |

`lib/deployment.ts` assembles the file list, so every remote command becomes:

```bash
docker compose -f deploy.yaml -f compose.media.yaml -f compose.whatsapp.yaml \
  --env-file /etc/sismepda/sismepda.env <subcommand>
```

Each overlay is added only when its file exists in the working tree. That
tolerance is required because preflight and backup run *before* the merge that
first delivers the overlay — without it, the very deploy introducing an overlay
could never run. Activation still refuses to recreate the app container without
the media overlay, and brings `whatsapp-worker` up once its overlay is present.

`compose.whatsapp.yaml` requires `WHATSAPP_WORKER_TOKEN` in the env file; the
worker exits immediately when it is empty. Preflight reports
`WHATSAPP_OVERLAY=` and `WHATSAPP_TOKEN=` as `present`/`absent` without printing
the secret. See [WhatsApp automation](../features/whatsapp-automation.md).

## One-command deployment from Windows

Routine releases run from the local machine; there is no manual classification
of "UI", "backend", or "database" deployment.

```powershell
cd D:\sismepda
npm run deploy:check     # read-only preflight, local + remote
npm run deploy:prod      # the deployment itself
npm run deploy:prod -- --dry-run   # print the plan, contact nothing
npm run deploy:status    # read-only, fast
```

`scripts/deploy.ts` is the only entrypoint; it owns process execution and
nothing else. Decisions live in two testable modules: `lib/deployment.ts`
(pure — topology constants, remote script builders, parsers, secret redaction,
forbidden-command guard) and `lib/deployment-flow.ts` (orchestration against a
`DeploymentRunner` interface). Because every side effect passes through that
interface, `tests/deployment-orchestration.test.ts` proves the abort ordering
with a fake runner, touching neither SSH nor any database.

### Step order

```text
local preflight (branch main, clean tree, origin = alamsyahn/sismepda)
→ npm test + npm run lint + npm run build
→ git push origin main
→ production preflight (repo, deploy.yaml, env file, docker, db container, clean tree)
→ deployment lock
→ fresh database backup + verification
→ git merge --ff-only <exact local SHA>, HEAD verified equal
→ docker compose --profile migration build migrate app whatsapp-worker
→ npx prisma migrate deploy
→ docker compose up -d app
→ docker compose up -d whatsapp-worker
→ healthcheck (container running, health healthy, /login reachable)
```

The build step names `whatsapp-worker` only when `compose.whatsapp.yaml` is
present in the working tree; otherwise it falls back to `build migrate app`.
That conditional keeps the very first deploy that *introduces* the overlay
working, because before the `git merge --ff-only` the file does not exist yet.

**Why `up -d whatsapp-worker` alone is not enough.** A newer Git source does not
imply a newer worker image. `up -d` only recreates a container when its image
changed, so if the worker is never rebuilt, activation is a no-op and the worker
keeps running the previous image's import graph — while `app`, which *was*
rebuilt, runs the new commit. Production showed exactly this: `app` created
minutes ago next to a `whatsapp-worker` created far earlier, with correct worker
code in Git that never reached runtime. Build precedes activation for both
services for this reason.

Activation deliberately does **not** pass `--force-recreate`. Worker recreation
is driven by image identity alone, so a deploy that does not change worker code
leaves the Baileys session and its WhatsApp connection untouched.

Each failure stops the chain and the later steps never run. Exit codes are
distinct per stage (1 local, 2 production preflight, 3 lock, 4 backup, 5 source,
6 build, 7 migration, 8 activation, 9 healthcheck).

### Predeploy backup

Every deployment — including a UI-only one — takes a fresh backup **before**
production is modified. `pg_dump --format=custom --no-owner --no-privileges`
runs *inside* the database container using the container's own local
authentication, so no password appears in an argument, an environment variable
sent over SSH, or a log; database and user names are read from the container's
`POSTGRES_DB`/`POSTGRES_USER`. The artifact is written to
`/srv/backups/sismepda/predeploy/YYYY-MM-DD_HH-mm-ss_<short-commit>.dump` (UTC,
so lexical order equals chronological order) and accepted only after exit code,
existence, size, and `pg_restore --list` all pass. Retention keeps the newest 20
files matching the predeploy filename pattern inside that directory only; no
other backup is ever touched. A failed backup aborts with
`Production application was not modified.`

### Concurrency lock

`mkdir /srv/apps/sismepda/.deploy.lock` is atomic, so a second deployment aborts
instead of interleaving. The lock is always released in a `finally` block. A
lock older than 90 minutes is *reported* as stale with the manual `rmdir`
command — never removed automatically, since that would defeat the guarantee.

### Safety guarantees

Every generated remote script passes `assertRemoteCommandSafe` before execution.
It rejects `prisma migrate reset|dev`, `db push`, `db seed`, `compose down`,
`docker volume rm`, `docker system prune`, `git reset --hard`, `git clean -f`,
force push, `DROP DATABASE`, `TRUNCATE`, and the legacy RBAC backfill. Commit
SHAs must match `^[0-9a-f]{40}$` before entering a remote command, backup
filenames are pattern-checked, and every dynamic value is POSIX-quoted. Scripts
are piped to `bash -s` over stdin rather than passed as arguments.

All printed output passes through `redactSecrets`, which masks connection URLs
and any `*SECRET*`/`*PASSWORD*`/`*TOKEN*`/`DATABASE_URL` assignment.

Deployment tooling never reads `.env.local` or any prodclone configuration.
`dev:local`, `dev:prodclone`, and `db:prodclone:refresh` remain entirely
separate; **prodclone is never sent back to production** — the sync direction is
production → local only.

### When something fails

| Stage | Effect |
| --- | --- |
| Local validation | Nothing is pushed, no SSH command is issued |
| Backup | Source, migration, and app are untouched |
| Build | Database unchanged, old app still running |
| Migration | New app is not started; backup path and previous commit are printed; no automatic seed, reset, or restore |
| Activation/health | Non-zero exit with attempted commit, previous commit, backup path, container state and recent app logs |

### Worker health is not a deployment gate

The healthcheck validates `app` only. Worker liveness is deliberately **not** a
deploy success criterion, because the interesting worker failure modes are
runtime concerns rather than deployment validity: WhatsApp pairing state, QR
scanning, and WhatsApp server reachability can all be broken while the deployed
image is perfectly correct. Gating on them would make an unrelated outage at
Meta fail a valid deploy, and the natural "fix" — retrying the deploy — would
rebuild and recreate the worker, disrupting a session that was fine.

If a worker probe is ever added, only `container running` and an internal
`/status` HTTP response may be asserted. `CONNECTED` state, a scanned QR, or
WhatsApp server availability must never become deployment requirements.

Check the worker after deploying instead:

```bash
docker compose -f deploy.yaml -f compose.media.yaml -f compose.whatsapp.yaml \
  --env-file /etc/sismepda/sismepda.env ps whatsapp-worker
```

There is deliberately no automatic code rollback: reverting code against an
already-migrated schema is not safe in general, so the tooling fails with
recovery metadata instead and leaves the decision to the operator.

## Fresh-database bootstrap (not part of a deploy)

The migrator image and `compose.yaml` now run `npx prisma migrate deploy` only.
Seeding a **new** database is an explicit, separate operator step:

```bash
docker compose -f deploy.yaml --env-file /etc/sismepda/sismepda.env \
  --profile migration run --rm --entrypoint sh migrate -c 'npx prisma db seed'
```

Release-specific data backfills follow the same rule: they are explicit,
versioned operator commands (see `docs/operations/rbac-cutover.md`), never an
auto-run over everything in `scripts/`.

## Manual cutover sequence

`npm run deploy:prod` covers routine releases. This manual sequence remains the
reference for a gated cutover that needs operator judgement between steps (a
rehearsed migration, an RBAC backfill, a legacy date repair).

Build before any database mutation — a failed build then costs nothing, because the database is still untouched.

1. Back up the exact target database and verify the artifact (`pg_restore -l` + checksum) before anything else. See `docs/operations/backup-restore.md`.
2. Rehearse against a **fresh** production snapshot (`npm run db:prodclone:refresh -- --keep-dump`). An older clone is not a valid rehearsal once new entries exist.
3. Update source with `git merge --ff-only origin/main`. Never force-reset; rollback of source must stay possible.
4. Build both images, still before database mutation:
   ```bash
   docker compose -f deploy.yaml --env-file /etc/sismepda/sismepda.env --profile migration build migrate app
   ```
5. Stop the app writer, leaving the database running:
   ```bash
   docker compose -f deploy.yaml --env-file /etc/sismepda/sismepda.env stop app
   ```
6. Inspect migration status (read-only), then run each gate **separately** rather than chaining `migrate deploy && db seed`, so each step is observable:
   ```bash
   docker compose -f deploy.yaml --env-file /etc/sismepda/sismepda.env \
     --profile migration run --rm --entrypoint sh migrate -c 'npx prisma migrate status'
   ```
7. Legacy business-date repair (before the date-only migration) — the mechanics and collision rules are documented in [local database workflow](local-database-workflow.md).
8. `npx prisma migrate deploy`, then re-check status.
9. `npx prisma db seed` — **only** when bootstrapping a fresh database. It is not part of a normal release and is no longer chained to `migrate deploy`.
10. RBAC backfill if still required — see `docs/operations/rbac-cutover.md`.
11. Start the app and verify health, logs, restart count:
    ```bash
    docker compose -f deploy.yaml --env-file /etc/sismepda/sismepda.env up -d app
    ```

Do not publish app/database ports or create duplicate Caddy/PostgreSQL services. Application rollback is image/config rollback; database migrations have no automated down path and may require restore. The repository has no CI/CD automation, pinned image registry tag, or proven live rollback procedure.

### Running SQL files against the production container

Piping SQL over an SSH heredoc conflicts with `psql`'s own stdin: the outer heredoc consumes the input and the statement silently never runs, while the surrounding command still reports success. Copy the file into the container instead, and check the exit code explicitly:

```bash
docker cp prisma/legacy-date-repair.sql sismepda-db-1:/tmp/repair.sql
docker exec sismepda-db-1 psql -U sismepda -d sismepda -v ON_ERROR_STOP=1 -f /tmp/repair.sql
```

Always confirm a mutation by re-reading row counts afterwards; never infer that it committed from a zero exit status alone.

## Build must not require a database

`next build` prerenders any page that has not touched a dynamic API. Authorized pages stay dynamic only because `getAuthorizationContext()` calls `requireUser()` (which reads cookies via `auth()`) **before** it issues the RBAC readiness query. If that order is reversed, the build runs Prisma queries inside the Docker builder stage — which has no database access — and fails with `Can't reach database server` on pages such as `/bos`. `tests/deployment-contract.test.ts` pins the ordering; see `docs/architecture/rbac.md`.

## Migrator image contents

The migrator stage runs migrations, the seed, and the one-time legacy backfill. It therefore ships `prisma/`, `lib/`, `app/generated/`, `prisma.config.ts`, `package.json`, and `tsconfig.json`. The last one is required rather than incidental: `lib/rbac-backfill.ts` imports via the `@/*` path alias, which `tsx` resolves from `tsconfig.json`. Without it the backfill command fails with `MODULE_NOT_FOUND` inside the image. `tests/migrator-packaging.test.ts` locks this contract.

The migrator's default command is `npx prisma migrate deploy` alone; seeding is a separate explicit invocation. Production migration uses `prisma migrate deploy` only. `prisma migrate dev`, `prisma db push`, and `prisma migrate reset` are development-only (`npm run db:migrate:local`, `npm run db:setup:local`) and must never run against production. No npm script targets production for schema work; `tests/cli-surface.test.ts` enforces that.

The seed neither runs the legacy backfill nor writes a readiness marker, so a normal deploy or restart cannot silently re-grant revoked authority. The backfill is a separate explicit command; see `docs/operations/rbac-cutover.md` for the gated sequence, rollback limits, and session-continuity rules.
