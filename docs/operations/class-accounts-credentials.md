# Class account management and temporary credentials

SIPINTAR exposes **Akun → Kelola Akun Kelas** at `/akun/kelas`. This is a separate, narrower workflow from the school-wide administrator tools. The SISMEPDA database remains the only identity store.

## Authorization and provisioning

- `students.accounts.manage.assigned_classes` is registered as sensitive and added to the `guru` template/existing role by the reviewed additive migration `20261210020000_class_accounts_credentials`. The permission alone is insufficient: the active user must be a teacher, have no student/guardian role, and be the current `SchoolClass.homeroomUserId`. System admin does not bypass the actual homeroom restriction in this endpoint. Custom teacher roles need an explicit grant.
- GET `/api/e-uks/portal/class-accounts` accepts no caller-selected class/user ID. Rows are filtered by the current teacher's actual homeroom. POST accepts only `{studentId,kind:student|guardian,action:create|reset,password?:string}`. The transaction locks the student/class, rechecks assignment, current credentials and current role grants, and shares the authority mutation lock. Transfer/reassignment/revocation cannot create an unrestricted reset path. Mixed/privileged/teacher/inactive target accounts fail closed and require an administrator.
- Student login uses the existing NIS. A new guardian login uses `wali-<NIS>` after collision checks. One guardian account is uniquely linked to one child; two children require two logins. An existing guardian's actual login is retained. There is no bulk provisioning, parent matching, default password based on birth date, or production fixture.
- Random temporary passwords are 24-character base64url secrets. The teacher may instead supply a temporary password of at least 6 characters, at most 72 UTF-8 bytes. Both expire in 24 hours and require replacement. Plaintext is returned once in the authenticated no-store response and kept only in the current modal's memory. Closing it, navigating or changing account removes that display. If a response is lost, refresh the roster and perform an explicit reset; do not claim to recover the old secret.
- The roster distinguishes temporary, personally changed, and older accounts whose change status was not recorded. It never infers a historical change merely because an account exists. The UI never retrieves a private password/hash.

## Credential gate and session revocation

The additive User fields hold credential version, change requirement, temporary expiry and change/reset/review timestamps. Existing password hashes are not replaced. A one-time CAS-protected review compares a linked student/guardian's current birth-date default against the existing hash in server memory. Only an exact match sets the change requirement, including for already-issued sessions. Existing personal passwords remain intact. No hashes/birth dates are output by this review.

Every Auth.js session callback and current-user server guard compares the signed credential version with the database. Legacy tokens without the claim represent version zero only; JWT update payloads cannot adopt a newer version. Reset increments the version, revoking older cookies across devices. Handoff tickets and the native workspace cookie carry the version too and cannot mint a current session from a stale proof. Admin resets mark credentials temporary and revoke sessions. New staff and student accounts created through the admin UI require a password change.

While change-required, `/me` returns only the minimal identity, the requirement flag and disabled capabilities. Private handlers return 428/no-store; native pages redirect to SIPINTAR `/ganti-password`. The only credential exception is the authenticated owner-change endpoint (and same-origin native password handler); no health/chat/class management data can be accessed. Expired temporary credentials cannot authenticate or complete a change; a new teacher reset is required. Auth signout remains available.

POST `/api/e-uks/portal/password` accepts only current/new password for the session owner. It validates the current password, requires at least 6 characters with the bcrypt 72-byte limit, rejects an unchanged password, and applies rate limiting. CAS prevents an older completion from overwriting a concurrent reset. Successful completion clears the requirement/expiry, increments the version, records an audit event without secrets and requires a fresh login. There is no periodic rotation policy. Own password and admin reset audit use the existing protected UserAuthority trail, never plaintext or hashes.

## Release and recovery

Run lint/typecheck/build, default suites, disposable HTTP integration and `SIPINTAR_CLASS_BROWSER_CHECK=D:/sipintar/tests/support/class-accounts-native-check.mjs` before production. The bridge passes fictional cookies via stdin and tests actual login, provisioning and change against Next/Prisma. Preserve previous Curhat privacy guards/history grants and verify the logo/homepage still work. Physical keyboards/password managers are outside automated browser proof.

Read-only production preflight must confirm only this migration is pending, current runtime image/topology and eligible homeroom/role metadata. Take verified backups and retain the actual runtime image plus host configuration. Publish the backend using the official exact-SHA workflow, then verify migration/grant counts and healthy app. Publish SIPINTAR atomically and verify SHA/assets/anonymous APIs. Do not reset/create real student/guardian accounts for QA.

**Rollback floor:** retain this credential-aware backend on any frontend rollback. Previous frontend builds cannot perform the new mandatory change, so prefer fixing forward; the new server still denies private data. An older backend ignores credential versions/change requirements and could revive revoked sessions, in addition to the earlier Curhat hidden/withdrawn issue. Never restore it directly. First quarantine both complete public application origins with `deploy/credentials-lockdown.caddy`, validate/reload and verify 503 externally before changing the backend image. Keep new database fields, hashes, versions and privacy records. No automatic database restore/down migration is permitted. The snippet is a prepared recovery artifact; adding it does not activate maintenance mode.

## Production evidence, 10 December 2026 WIB

Backend `099a726c79db246679895abaf13fd532a8a06c3e` was deployed through the official workflow after full validation. Linux image build, migration, activation and healthcheck passed. SIPINTAR frontend `002bf2a465a862ace109f1f2fc032dcef50c9b24` is active; the final small fix makes guardian login guidance visible inside the form on mobile too. App/database are healthy and deploy lock is free. Documentation commits after this entry do not change those runtime SHAs.

Read-only metadata postflight confirmed the migration, the guru class-account grant, 27 eligible homeroom assignments, zero automatically provisioned guardian links and zero counseling-history grants. Counseling conversation links remain intact. Private anonymous endpoints returned JSON 401/no-store with CORS, foreign-origin POST returned 403 and preflight returned 204. No real account was created/reset and no actual counseling content was queried for QA. Authenticated flows were tested only with disposable fictional accounts.

Verified predeploy dump: `/srv/backups/sismepda/predeploy/2026-12-10_01-12-19_099a726.dump`. Complete verified postrelease set: `/srv/backups/sismepda/sets/backup-2026-12-10T011629Z`, database 11.02 MB, media 11.03 MB / 57 files. Names use server UTC. Actual previous runtime image `sha256:a0bd74634b3bbbfd3bf41f641028590d311a68fe72dd71a0686d3aac30ffcea3` is retained as `sismepda:before-class-accounts-20261210-099a726`; protected host recovery snapshot is `/var/lib/sismepda/operator-class-accounts/20261210-099a726`. The recovery Caddy snippet passed validation and a separate localhost 503 probe with admin API disabled; that test process was stopped. Production quarantine has not been activated. The rollback floor above remains mandatory.

Validation: backend default suite 1,934 passed / 28 skipped / zero failed (1,962 total), lint/typecheck/build passed; five relevant HTTP integration tests passed, including the native SIPINTAR-to-Next database bridge. Frontend 15 unit and 41 browser tests passed; six affected browser tests passed after the mobile guidance adjustment. Final production Chromium checks at 320/390/1440 confirmed unchanged logo, working public galleries/reader, anonymous class/password guards, visible guidance, no overflow and no JavaScript errors. Physical device keyboard/password-manager behavior is not proven by these automated tests.

## Password policy release, 12 December 2026 WIB

Backend commit `605ee266b3661db31c0e3682a646ed5f3095e582` runs as image
`sha256:e7a374e31f0db456a527b6b396ea65bc24a7294b11929413f3eb0c46c5ceef64` on `smpn2`. The release applied the six-character rule
and marked newly created staff credentials for replacement. Validation included
unit tests, lint, typecheck, production builds and the real HTTP account
lifecycle with a SIPINTAR browser session over fictional data. The npm audit
reported 19 high and 23 moderate findings in the existing build dependency tree.

The predeploy dump in `/srv/backups/sismepda/predeploy/password-605ee266b3661db31c0e3682a646ed5f3095e582.h8bawWmN` passed checksum and full archive
validation. The previous app image is retained as
`sismepda:before-password-605ee266b3661db31c0e3682a646ed5f3095e582` for an app-only rollback. Production HTTPS and session
boundary probes passed during the three-minute observation. The database and
WhatsApp worker retained their container IDs and restart counts. The migration
inventory held at 69 applied migrations.

SIPINTAR frontend `c116f3b9164855e3c55b6985581495973975c619` was published by atomically switching
`/srv/apps/uks/current`. The retained previous frontend is
`/srv/apps/uks/releases/sipintar-a4fb5eb8eac36c5bc4701967aa4d396cb5ddc71f`. Public routes and assets passed release verification.
