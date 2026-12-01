# Periode Akademik

`/pengaturan/periode-akademik` manages school semesters. Read access requires
`school.settings.read`; every preparation, preview and activation additionally
requires `school.settings.update`. Optional copying of extracurricular programs
also requires `kesiswaan.manage`. Rights are re-read from the database. The API
at `/api/admin/academic-periods` verifies same-origin before mutations and never
connects to WhatsApp.

## Operator workflow

1. On an existing installation, choose **Daftarkan periode berjalan**. Use the
   current academic year/semester, verify the dates, save, open the preview and
   activate. Current legacy settings are suggested; expired/invalid legacy
   settings instead suggest the semester containing today's school date.
   This first activation can repair stale settings. Once an ACTIVE period exists,
   transitions must follow semesters in order. Registration and migration do not
   infer or rewrite old attendance or move students.
2. Choose **Siapkan semester berikutnya**. Ganjil suggests Genap in the same
   school year; Genap suggests Ganjil in the next school year. Academic years
   must be consecutive `YYYY/YYYY`. Suggested dates are July–December and
   January–June; operators may narrow them to the school's calendar.
3. Preparation is editable, versioned, and cannot overlap another registered
   period. It has no effect on the active school settings. A future semester may
   be prepared now, but activation requires the school date to be within its
   inclusive date range.
4. Optionally select copying of active extracurricular programs, active coaches
   and active open memberships. Attendance, meetings, achievements and reviews
   are never copied. Existing populated target programs block copying; disabling
   copying preserves them. Existing Kesiswaan dates are never silently changed;
   they must match the academic target dates when copying.
5. Open **Pratinjau aktivasi**, inspect its counts and blockers, enter a reason,
   and acknowledge the effect. If relevant data changes, refresh the preview.
6. Activation archives the previous active period, activates the immediately
   following semester, synchronizes `SchoolSetting.academicYear/semester`, and
   ensures a Kesiswaan period exists. The whole operation, transition snapshot,
   optional program copy and audit record commit in one serializable transaction.
   Newly created Kesiswaan periods, programs and memberships also retain their
   normal `KsHistory` records.

No period delete endpoint exists. Active and archived dates cannot be edited.
Past periods can be registered as archives only when they end before the active
period; this makes date-based reports available without claiming a historical
roster that was never recorded. Archived metadata does **not** lock all business
records: existing correction permissions and rules still apply.

## Preservation and boundaries

`AcademicPeriod` owns identity, dates, state and optimistic version. A partial
unique index permits one ACTIVE row. Period operations and general settings
writes share an advisory transaction lock; stale general-settings submissions
cannot overwrite the year/semester after a transition. Concurrent activation,
duplicate periods and overlaps are rejected. The migration only creates the two
new tables/indexes: it does not initialize periods or alter any existing row.

`AcademicPeriodTransition` preserves actor identity, reason and an immutable
snapshot of the old/current and target context, active student-class roster,
homerooms, active schedule revision/entries, workbook links and review states,
and selected extracurricular configuration. It copies no health information or
credentials. The page exposes history metadata, not the raw snapshot. The generic
AuditLog also records `ACADEMIC_PERIOD_SAVED/ACTIVATED` atomically.

Changing semester never promotes or graduates students, resets workbooks,
deletes attendance/health records, changes financial transactions, or overwrites
the active timetable. Existing schedule/homeroom/workbook state continues, and
the transition snapshot preserves its boundary state. Yearly promotion and
per-semester workbook editing are separate workflows, not implicitly executed
by activation. BOS follows its financial year independently.

## Reporting

Semester XLSX downloads on Rekap Kelas and Export Data use one registered active
or archived period's complete inclusive dates and contain Ringkasan/Detail tabs;
see [attendance reporting](attendance-reporting.md#rekap-semester-xlsx). Unlike the
legacy all-history CSV, this download requires a registered semester.

`/rekap-siswa` and its CSV export share the same inclusive semester date filter.
The default is ACTIVE, `period=all` explicitly selects all history, and an active
or archived period id selects that range. Draft ids are rejected. Without any
registered active period, the existing all-history behavior remains available.
The status-date is clamped to the selected period and returned to the screen;
filenames identify the chosen semester. Both read and export keep their original
independent class-scope guards. Historical rows still use the student's current
class/access scope until effective-dated enrollment is implemented (TD-006).

Attendance semester trends and E-UKS class semester monitoring use the registered
active start/end rather than assuming January 1/July 1. Before initialization,
they retain their previous setting-derived start date. Daily dashboard/input
remain date-based, so historical attendance stays reachable.

## Verification

- `tests/academic-period.test.ts`: input/date bounds, progression, activation
  rules and historical date projection.
- `tests/academic-period.integration.test.ts`: full forward migrations in an
  isolated local schema, preserved business rows, stale previews, simultaneous
  activations, injected late-write rollback, program-copy isolation, reports and cleanup. Run through
  `scripts/with-db.ts local`; it refuses remote/production database names.
- `tests/academic-period-http.integration.test.ts`: the built application against
  a separate temporary local schema, including current permissions, same-origin
  checks, stale settings, recap/export parity and cleanup. Run through the same
  local target selector after `npm run build`.
- Production installation uses the normal migration/deployment workflow. Never
  run a workstation migration against production or seed/recreate school data.
