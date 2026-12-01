# Database architecture

PostgreSQL is the only durable store. Prisma 7 uses `@prisma/adapter-pg`; `lib/database-config.ts` extracts an optional `?schema=` parameter and passes it to the runtime adapter, allowing isolated local schemas. Prisma CLI configuration is in `prisma.config.ts`; `prisma/schema.prisma` and the migration directories are the canonical model inventory and forward history.

## Domain ownership

- Academic calendar: `AcademicPeriod` (unique year/semester, one active period)
  and immutable `AcademicPeriodTransition` evidence. Date-only ranges do not
  reassign historic attendance; see [Academic periods](../features/academic-periods.md).

- Identity/school: `User`, `SchoolClass`, `SchoolSetting`, `SchoolHoliday`.
  `SchoolHoliday.kind` (`HolidayKind`) selects how a row is read: `SINGLE` and
  `SCHOOL_DAY` use `date`, `RECURRING` uses `weekday` plus `startDate`/`endDate`
  with a null `endDate` meaning indefinitely. `date` is therefore nullable and
  uniqueness is `(kind, date)` rather than `date` alone.
- Attendance: `Student`, `AttendanceDay` (unique class/date), `Attendance` (unique day/student), `StudentViolationPoint`.
- Teacher: `Subject`, `TeacherSubject`, `TeachingAssignment`, `AdditionalDuty`.
- Workbook: `Workbook`, `WorkbookItem`, `TeacherWorkbook`, `TeacherWorkbookItemStatus`.
- BOS: `BosSetting`, `BosCategory`, `BosEntry`, `BosDocument`.
- Sarpras: `SarprasLocation`, `SarprasItemType`, `SarprasItem`, `SarprasPhoto`, `SarprasHistory`.
- E-UKS menstruasi: `MenstruationRecord` (jenis EPISODE/WEEKLY/PROFILE), `MenstruationHistory` (detail perubahan privat), `MenstruationConflict` (usulan tertunda), `MenstruationRequest` (idempotensi per aktor/request). `User.studentId` unik nullable mengikat akun pribadi ke siswa; seluruh relasi identitas dan atribusi menstruasi memakai RESTRICT agar riwayat tidak hilang otomatis. Tanggal episode/minggu memakai DATE; waktu pencatatan timestamp. Lihat [E-UKS](../features/e-uks.md).
- Cross-module: `AuditLog`; untuk menstruasi hanya metadata aksi/identitas perubahan, tanpa detail kesehatan.

## Lifecycles and invariants

Classes and students are retained by restrictive foreign keys where attendance history refers to them. Student deletion is an explicit ADMIN operation that first deletes related attendance records/points as implemented by the route. Teacher deletion reassigns attendance submissions to the acting admin before deletion because submission ownership is restrictive. Homeroom deletion effects use `SetNull`. A student with a linked account or menstrual records/history/conflicts cannot be permanently deleted. Accounts with menstrual attribution or idempotency requests cannot be permanently deleted either; both routes return counted HTTP 409 and recommend deactivation rather than erasing or reassigning private history.

Workbook child data cascades with workbook/user/item deletion; reviewer deletion sets reviewer to null. BOS category references restrict category removal (the UI deactivates categories); documents cascade with entries, and creator/updater deletion sets null. Sarpras location/item-type references restrict deletion while used; item photos/history cascade; actor/creator/updater deletion sets null. Sarpras enforces nonnegative quantities and condition-total equality in both domain validation and a database check constraint. A partial unique index enforces unique root location slugs because PostgreSQL treats nullable composite keys specially.

Binary bytes are stored directly for user photos, favicon, app logo, and Sarpras photos; the accepted size of each is governed by the upload policy (`SchoolSetting` global defaults plus `UploadPolicyOverride` per slot, see [Upload architecture](uploads.md)) and applies only at upload time, never to stored rows. BOS monetary values are `Decimal(14,2)`.

Business calendar fields—including `AttendanceDay.date`, `SchoolHoliday.date`, `User.teachingSince`, `AdditionalDuty.startDate`, `Student.birthDate`, `StudentViolationPoint.occurredAt`, `EuksVisit.occurredAt`, `StudentHealthMeasurement.measuredAt`, `BosEntry.occurredAt`, and `SarprasItem.acquisitionDate`—are PostgreSQL `DATE` via Prisma `@db.Date`. Their domain representation is canonical `YYYY-MM-DD`; `lib/school-date.ts` is the only parsing, arithmetic, formatting, query-range, and Prisma codec boundary. Prisma represents `DATE` as a JavaScript `Date`, so adapters encode/decode UTC midnight only; that UTC representation is an implementation codec, not an instant or school-local midnight.

Real instants such as `createdAt`, `updatedAt`, `submittedAt`, and `reviewedAt` remain timestamps. Project them only with the configured `SchoolSetting.timeZone` IANA zone. Migration `20260909100000_use_date_for_business_dates` aborts on any non-midnight legacy value or unique-key collapse instead of guessing its intended calendar date; audit such values before deployment.

## Migrations and seed

Student scanning adds `StudentQrCredential` (hashed opaque credentials; one active
per student enforced by a partial unique index), `ScanEvent` (operator/class
snapshot, timestamp, school date and domain result), and `AttendanceDay.revision`
for serialized compare-and-set roster saves. The migration is additive and
registers four scan permission catalog entries without changing role grants.
Deleting a student cascades credentials but sets the scan's student relation to
NULL; deleting a visit clears its event link, rather than erasing the scan log.
Operator ids/names in scan history are snapshots, so account deletion does not
erase attribution. QR plaintext and UKS complaint text are not duplicated into
ScanEvent. Runtime behavior is documented in [Attendance](../features/attendance-reporting.md)
and [Students](../features/students.md).

Production uses `prisma migrate deploy`; development scripts use `prisma migrate dev`. The seed requires `DATABASE_URL`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD`; it idempotently seeds the RBAC permission catalog, role templates and compatibility bundles, creates the initial admin **only when the database has no users at all** (as a `system_admin` member; a colliding e-mail aborts), 27 classes (VII–IX A–I), the singleton school setting, and four workbook masters with 19 items. It never modifies existing accounts. The one-time legacy access backfill is a separate operator command (`npm run db:rbac-backfill`, see `architecture/rbac.md`). It deliberately does not delete workbook/items outside the current master because user links/statuses may depend on them.

Schema validation: `npx prisma validate`. A migration must update both `schema.prisma` and a forward migration, regenerate the client, and be exercised against an isolated schema before deployment.
