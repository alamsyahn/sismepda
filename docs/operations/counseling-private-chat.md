# Private Ruang Curhat: release and recovery

This is an additive SISMEPDA database change, not a frontend-only release. No shadow database, automatic account provisioning, permission grant, seed or identity-reveal tool is introduced.

## Migration to review

`20261210010000_counseling_private_chat` adds immutable-mode conversation records, protected attachment bytes, personal hidden-message records and edit revisions. Existing named and anonymous messages retain their original IDs and bodies; each legacy stream is attached to a conversation of its original mode. Student read state is preserved. The new counselor read flag starts conservatively unread, because no historical counselor read receipts existed. No read/success state is fabricated. A BEFORE INSERT compatibility trigger attaches old in-flight writers to the correct legacy-mode conversation, preventing messages arriving during activation from losing their conversation link. It uses the trigger table schema explicitly, including in disposable rehearsal schemas.

The migration registers `euks.counseling.history` but assigns it to NO role. Both current Tim Konseling membership with manage AND an explicit history grant on a current role (not the implicit system-admin bypass) are required; general admin grants and student accounts cannot read revisions. No identity-unmasking permission or endpoint exists.

`StudentGuardianAccount` enforces unique user and unique child. One child has one guardian login; a parent with two children uses two separate logins. Reads resolve this link from the active authenticated account, never a browser-supplied child ID. This release does not create real guardian accounts or choose initial passwords. Operator provisioning needs a verified child/account mapping and explicit credential handling; no automatic matching on parent name/phone or existing student account occurs.

## Deployment gates

1. Lint/typecheck/build and default suites in both repos; disposable-schema HTTP tests and the optional browser-to-real-backend bridge. All fixtures must be fictional. The bridge receives temporary fixture cookies through stdin, not command arguments. Confirm every temporary schema is dropped.
2. Read-only production preflight against the existing host topology, including the currently active image and host-specific release overlay. Never create a parallel Compose stack. Confirm ONLY the reviewed migration is pending and the history permission has no assigned roles.
3. Use the repository's exact-SHA production workflow, deploy lock and verified PostgreSQL/media backup. Build the Linux image before database mutation. Keep the currently running image and host configuration for recovery. Rehearse the additive migration and verify legacy row IDs/body hashes/counts without outputting content.
4. Deploy the backend before the SIPINTAR frontend. Anonymous/guardian/attachment denial smoke tests may use ephemeral fictional fixtures only; do not open or send genuine counseling messages. Verify no automatic grants/provisioning happened. Frontend publishes atomically with previous release retained. Caddy must allow microphone=self, blob images and blob media; keep the existing origin/write restrictions.
5. Verify public shell/assets, backend health, exact SHA, anonymous private APIs returning JSON denial/no-store and unchanged logo. Do not use genuine counseling data for screenshots or logs.

## Privacy floor for recovery

The old backend predates hide/withdraw protections. Reverting to that image after the new actions have been used could expose suppressed content. A plain backend image rollback is therefore NOT an acceptable recovery procedure.

Frontend-only rollback: restore the previous static symlink while retaining this privacy-aware backend and its additive schema. The legacy counseling endpoint also applies hidden/withdrawn filters and guardian denial. It returns a neutral attachment placeholder to old clients. Do not restore the database.

Backend recovery: first quarantine UKS endpoints on BOTH public origins with `deploy/counseling-lockdown.caddy`; back up the live site files, import the snippet before the proxy handlers, validate Caddy and reload atomically. Probe `/api/e-uks/portal/counseling`, its `/chat` and `/attachment` children, `/guardian`, `/student`, and native `/e-uks` on both domains and require 503, including with a fixture session. If any probe fails, DO NOT revert the backend. Keep quarantine until a privacy-aware backend is restored and its access tests pass. Other school modules can remain available. Preserve all new tables/columns and hidden/withdrawn records; no automatic down migration, unhide or restore is allowed.

No production quarantine/configuration has been activated merely by adding this artifact. Runtime host configuration changes must follow the existing release procedure.

## Device boundaries

Voice recording and camera capture require actual browser permission. Browser tests use a synthetic Chromium microphone; physical cameras/microphones, iOS/Android keyboard behavior and installed PWA icon rendering need device checks. In-app unread and Badging API calls share one server count and reset on account switch/logout. OS payload is only `Ada pesan baru` with no counseling label/name/content. Notifications currently rely on an open app polling the server; no background Web Push subscription or provider is provisioned. Do not claim delivery with the app/browser fully closed, or claim the installed icon was verified from API stubs.


## Dependency validation for this release

The initial lockfile audit had 46 advisories, including three critical packages. Next.js was advanced from 16.3.3 to 16.4.5, sharp is pinned at 0.35.5 for private image decoding, the Next ESLint config matches 16.4.5, and compatible transitive cross-spawn/proxy-addr fixes were applied. The resulting audit has zero critical packages and 42 pre-existing high/moderate advisories (19 high, 23 moderate), with no newly introduced advisory package. This is not a claim that the dependency tree is vulnerability-free. Broad unrelated dependency upgrades were not forced.

Sources checked: https://github.com/advisories/GHSA-2464-fhr4-w9xw ; https://github.com/advisories/GHSA-w3gc-668g-rf8f ; https://github.com/advisories/GHSA-jqcg-44mw-7w3h . The installed Next 16.4.5 route-handler guide was reread after upgrading. Linux image and HTTP tests must be rebuilt/rerun with the patched lockfile.


Lockfile portability: the first production image build stopped at npm ci because Windows-generated optional WASM dependency entries were incomplete. No migration or app activation ran. The candidate lockfile was regenerated in an isolated Linux container using the exact pinned Node image, and the same Linux npm ci validation passed before the revised source was released. No install checks were bypassed. Inbox search was also moved to POST body before publishing the frontend, avoiding personal search terms in access-log URLs.

## Production outcome, 10 December 2026 WIB

Backend source `8267bdabc77d0c8f51c71c973bd452aa24b2c705` passed the official deployment workflow, Linux image build, additive migration and healthcheck. Frontend source `9c96e79269bc2a9dcbbeb35f4e9a49e116c0921d` was then published atomically to SIPINTAR. The deployment lock is free, repository is clean and app/database are healthy. The previous runtime image (not merely the previous server checkout, which had advanced during the failed build) is retained as `sismepda:before-private-chat-20261210`, with host configuration in the protected operator recovery directory. Do not activate that image without the privacy quarantine described above.

Read-only metadata postflight confirmed the migration finished, legacy named/anonymous counts were preserved, neither stream had a missing conversation link, history had zero role grants and no guardian-child links were provisioned. Anonymous chat/unread/attachment/guardian/legacy APIs returned JSON 401 with no-store and the expected CORS origin; foreign-origin POST returned 403 and preflight returned 204. No genuine counseling content was queried or written for QA.

Verified predeploy database backup: `/srv/backups/sismepda/predeploy/2026-12-09_21-36-05_8267bda.dump`. Verified complete postrelease set: `/srv/backups/sismepda/sets/backup-2026-12-09T214322Z`, database 11.00 MB and media 11.03 MB / 57 files. Backup names use UTC server time. Production anonymous Chromium checks at 320/390/1440 confirmed the unchanged logo, public galleries/magazine reader, no page overflow or JavaScript errors, and the intended camera/microphone/CSP headers. Physical-device boundaries remain as stated above.

Validation evidence: backend default suite 1,933 passed / 27 skipped / zero failed (1,960 total), lint/typecheck/build passed; both disposable HTTP integration tests passed, including the optional native SIPINTAR browser bridge against the actual temporary backend. Frontend lint/typecheck/build and 15 unit tests passed; 38 browser tests passed, followed by 10 affected browser checks after the POST-search adjustment. Temporary schemas were cleaned; no real accounts or automatic history grants were created.

## Curhat synchronization follow-up (10 December 2026)

The authenticated `/api/e-uks/portal/counseling/events` stream emits only an empty refresh event. Every second it compares aggregate metadata (counts, versions, read flags, edit/withdraw timestamps) filtered to the actor's authorized conversations and personal hidden entries. Bodies, attachments and anonymous owner mappings are not selected. Native and legacy database writers are covered without in-process event-bus assumptions. Connections expire after 25 seconds and reauthenticate on reconnect; ordinary authorized API reads remain mandatory for all content. The portal falls back to three-second refreshes on stream failure. No background push delivery with the browser closed is added.

Message responses now include `read`, based on the recipient-side stored read flag. Thread responses include `participant`, a boolean indicating the current viewer owns the conversation. Thread unread follows this ownership rather than the selected inbox mode. This fixes student outgoing messages incorrectly counted as unread and counselors viewing their own conversations with the wrong message direction. No migration, grant, seed or production message mutation is required. Deploy this backend before the corresponding SIPINTAR frontend. Maintain the existing privacy floor on rollback.

## Counselor aliases and deletion

Apply migration `20261216010000_counseling_inbox_tools` before the new backend and publish the corresponding SIPINTAR build after it. The migration adds nullable deletion markers and a team-only alias to existing chat records without changing grants or old messages. Name attribution uses the existing reply author reference for current counselors viewing another participant's conversation. The participant response omits both the reply author name and the internal alias.

Message deletion removes student messages from both participants' API views. Conversation deletion closes the chat for both and excludes its contents from new and legacy reads, history, unread counts and attachment access. Both actions preserve the original records in PostgreSQL. A legacy client can send a new message after deletion, which goes to an active conversation. The closed conversation stays closed.

The backend privacy floor now includes the deletion markers. After the feature is used, a frontend-only rollback can keep this backend. Quarantine both origins before any backend rollback to a release that ignores these markers, and keep the markers during recovery.

## Counselor Web Push

Apply `20261216020000_counseling_web_push` before starting the new Sismepda backend. Set persistent `SIPINTAR_PUSH_PUBLIC_KEY` and `SIPINTAR_PUSH_PRIVATE_KEY` using one VAPID P-256 pair in the production secret environment and set `SIPINTAR_PUSH_WORKER=1` for the long-running Next Node app. Keep the private key out of logs and source control. Deploy and probe the backend before publishing SIPINTAR with the updated service worker. Replacing the key pair requires devices to opt in again.

One row per browser subscription also holds its coalesced pending signal. The named and anonymous message tables enqueue on student sends in the same transaction. The worker checks the current counseling grant, account status, and credential version before delivery. It leases pending work, retries temporary delivery failures, drops stale signals, and removes expired subscriptions. The push request carries no payload. The service worker displays a fixed generic title and opens the authenticated Curhat route.
