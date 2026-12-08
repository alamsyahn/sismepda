# E-UKS

E-UKS is the school health unit (Unit Kesehatan Sekolah) module inside SISMEPDA. It is not a separate application or database: it reuses the same PostgreSQL database, the same `Student`/`SchoolClass`/`Attendance` data, and the same Prisma schema. Student, class and attendance data are never duplicated into E-UKS tables.

## Routes and navigation

| Route | Purpose | Access |
|---|---|---|
| `/e-uks` | Halaman Utama: visit totals plus complaint/treatment/monthly trends derived from visit history | `euks.view` |
| `/e-uks/pantauan-kesehatan` | Per-student health monitoring: nutrition status, sick-absence history, UKS visit history, IMT and KMS charts | `euks.view` |
| `/e-uks/pantauan-kesehatan-kelas` | Per-class health monitoring: nutrition distribution, sick/visit trends, top complaints, data completeness, student table | `euks.monitoring.read` |
| `/e-uks/riwayat-kunjungan` | UKS visit log — the write surface and source of truth for every E-UKS statistic | `euks.view`, writes require `euks.edit` |
| `/e-uks/panduan` | Panduan & Referensi: how the numbers are computed, how to read them, what to do next | `euks.content.read` |
| `/e-uks/pengaturan` | UKS identity, officers, facilities, and the standard complaint list | ADMIN |

`lib/nav.ts` renders E-UKS as one collapsible group between Kurikulum and BOS; `match: "exact"` on `/e-uks` keeps the home item from staying active on sub-routes, and `activeNavGroupId` opens the group on every E-UKS route. Pantauan Kesehatan Kelas sits directly *above* Pantauan Kesehatan Siswa, following the school → class → student hierarchy: the class view is the aggregation level an officer passes through before individual monitoring. Ordering is presentation only — both items keep `euks.monitoring.read`. Active state is safe despite `/e-uks/pantauan-kesehatan` being a string prefix of `/e-uks/pantauan-kesehatan-kelas`, because `matches()` in `lib/nav.ts` compares the full href or requires a `/` separator. Panduan & Referensi sits between the visit log and Pengaturan: it is read *after* the operational screens it explains, and before the configuration screen an officer rarely opens.

## Panduan & Referensi

`/e-uks/panduan` explains the module to its own users: where each number comes from, how to read it, what to do next, and what E-UKS deliberately does not claim. Access is `euks.content.read` — the existing right for E-UKS content that carries no student health data. No permission and no migration was added for it, because the page holds no personal data at all: an account that may read the UKS profile page may read the manual.

The content is static and version-controlled in `lib/euks-guide.ts`. There is no CMS, no table, no article API and no runtime fetch; updating the guide is a code change and a commit, which is also what keeps it reviewable alongside the algorithms it describes.

**The guide derives its figures from the implementation rather than repeating them.** The worked IMT example is computed by `calculateBmi()`, and every row of the nutrition table stores a representative z-score whose category comes from `categorizeZScore()` with the label from `nutritionCategoryLabels`. The KMS fallback sentence is selected from `KMS_FALLBACK_GENDER`. A changed cut-off therefore changes the printed table too; a guide that could silently contradict the calculation would be worse than no guide. `tests/euks-guide.test.ts` asserts that correspondence, plus the LMS formula against `lib/lms.ts`, and renders the hero, quick navigation and flow diagram with React so a dead anchor or a missing reference link fails the suite.

The page is entirely a server component. Its only interactive parts are native `<details>` panels for the technical LMS section and plain in-page anchors, neither of which needs `"use client"`, so nothing but HTML is shipped. The flow diagram (`components/e-uks/euks-guide-flow.tsx`) is HTML, Tailwind and lucide icons — no diagram dependency was added — and collapses from a four-column grid with side arrows to a vertical list with down arrows on narrow screens.

Callout colour is semantic, not decorative: blue informs, green marks recommended practice, amber warns, soft red marks a limitation, violet marks a calculation basis. Every tone is a transparent tint over the theme surface with `text-foreground`, so contrast holds in both themes without per-tone dark variants. `EUKS_GUIDE_LAST_UPDATED` is a constant edited by hand, never derived from the server clock: "last updated" must mean the content was checked, not that the page was opened.

Medical scope is a content rule, not a styling one. The page states repeatedly that E-UKS screens, monitors and documents but does not diagnose, and it carries no prescriptions, dosages, or diagnoses.

## Authorization

E-UKS authorizes through RBAC against the current database on every request; `lib/euks-access.ts` is a thin wrapper over `requirePermission()`. Rights are granular per operation — `euks.content.read` for public-facing content, `euks.overview.read` for visit aggregates, `euks.visits.read/create/update/delete`, `euks.visits.notify` (send the WhatsApp notification; separate from editing because the message leaves the system and cannot be recalled), `euks.monitoring.read`, `euks.measurements.read/create/delete`, `euks.sick_absences.read/update`, `euks.complaint_options.read/create/update`, `euks.profile.update`, and `create/update/delete` for officers, facilities, hero images and hero logos. Holding one never widens another: a visit editor does not gain sick-absence editing, and reading complaint options does not permit configuring them.

E-UKS is school-wide for domain permission holders; homeroom assignment never restricts it. Health data is never public and `/e-uks` is not a public page. Permission also governs the payload, not just rendering: an account with only `euks.content.read` triggers no measurement, visit or sick-absence query at all, rather than receiving the data and having React hide it. `euks.sick_absences.update` may change only `note`/`followUp`, and only on attendance rows whose status is `SAKIT` as verified from the database — never status, date, class, or general attendance.

## Kartu Menstruasi

Pencatatan ini privat dan tidak membuat diagnosis, penilaian “tidak normal”, prediksi kesuburan, atau dugaan kehamilan. Hanya siswa aktif dengan `gender = PEREMPUAN` memenuhi syarat; gender kosong tidak diasumsikan perempuan.

- `/kartu-menstruasi`: akses pribadi melalui akun `User.studentId`, bukan NIS/NISN atau ID pada URL. Siswa mencatat **Mulai haid**, melengkapi **Sudah selesai**, atau menambah/koreksi catatan sebelumnya. Keluhan opsional dan tidak ada kewajiban pengisian harian.
- `/e-uks/pantauan-kesehatan`: kartu individual dimuat hanya dengan `euks.menstruation.read`, terpisah dari izin pantauan umum.
- `/e-uks/menstruasi-mingguan`: petugas memilih kelas/minggu, mencari nama, menyunting konfirmasi, dan menyimpan perubahan. Episode siswa yang sudah masuk tetap menjadi riwayat yang sama; jangan membuat episode baru untuk setiap minggu.

Izin petugas adalah `euks.menstruation.read/create/update/review`; izin siswa adalah `euks.menstruation.read.own/create.own/update.own`. Grant ini tidak diberikan kepada pemegang `euks.monitoring.read` maupun template Pengurus UKS secara otomatis. Administrator menetapkan izin petugas secara eksplisit di Akses. Endpoint dan loader memeriksa grant terkini serta tautan akun dan identitas siswa di server.

`MenstruationRecord.kind` memisahkan **EPISODE**, **WEEKLY**, dan **PROFILE**. Episode mempunyai tanggal mulai yang diketahui serta tanggal selesai nullable. Konfirmasi mingguan mempunyai Senin `weekStart` dan status **HAD / NONE / UNKNOWN**; HAD tanpa tanggal mulai tidak menciptakan episode. Tidak ada baris berarti belum ada informasi, bukan NONE. NONE hanya berasal dari konfirmasi eksplisit, tanpa tindakan massal yang mengubah baris kosong menjadi tidak haid. Profil mempunyai tiga pilihan eksplisit: “Belum ada informasi” (NULL), “Belum pernah haid” (true), dan “Sudah pernah haid” (false); tidak diisi otomatis dan tidak disamakan dengan konfirmasi mingguan.

Tanggal kejadian memakai PostgreSQL DATE dan codec `lib/school-date.ts`; waktu pencatatan tetap timestamp. “Hari ini” memakai zona waktu sekolah yang dikonfigurasi. Tanggal aktual masa depan dan akhir sebelum mulai ditolak. Kalender menandai rentang yang diketahui; bila selesai kosong hanya tanggal mulai yang ditandai. Akhir kosong tidak berarti masih haid sampai hari ini. Durasi dan jarak tanggal mulai hanya dihitung bila inputnya tersedia; bulan tanpa catatan bukan bukti tidak menstruasi.

Keluhan mingguan disimpan terpisah pada konfirmasi; tanggal mulai kosong tetap tidak membuat episode. NONE yang berlawanan dengan hari episode terkonfirmasi, atau episode yang berlawanan dengan NONE, menghasilkan konflik. Tanggal selesai kosong hanya membuktikan tanggal mulai, bukan seluruh minggu berikutnya. Untuk pertentangan fakta atau episode tumpang tindih, petugas mempertahankan catatan saat ini (`KEEP_CURRENT`), mengoreksi catatan lawan secara eksplisit dengan versi terbaru, lalu mengirim ulang usulan. `APPLY_PROPOSED` tidak melewati aturan integritas dan tidak menimpa pertentangan secara otomatis.

`MenstruationHistory` menyimpan perubahan privat, sumber STUDENT/UKS, dan pencatat. `MenstruationConflict` menyimpan usulan yang perlu ditinjau, bukan menimpa perubahan lain diam-diam. `version` adalah token konkurensi, dan `MenstruationRequest` menyimpan hasil berdasarkan `(actorId, requestId)` untuk pengiriman ulang. Loader kartu menyaring usulan konflik dan snapshot riwayat ke siswa terkait untuk akses pribadi maupun petugas baca-saja; hanya izin review khusus dapat melihat batch lengkap. Versi konflik direspons dari target logis saat ini, termasuk bila catatan baru muncul setelah konflik dibuat. Audit umum hanya mempunyai identitas perubahan dan aksi; detail tanggal/keluhan tidak digandakan ke log umum. Data menstruasi tidak disertakan dalam cetak kesehatan umum, rekap kelas umum, atau notifikasi.

Migrasi `20261014120000_menstruation_card` aditif: tautan akun nullable dan empat tabel baru, tanpa seed siswa atau backfill kejadian. Terapkan lewat migrator aplikasi dan regenerasi Prisma. Migrasi lanjutan `20261014140000_register_menstruation_permissions` mendaftarkan delapan izin secara idempoten dan memperbarui metadata katalog saja. Deployment tidak perlu menjalankan seed; migrasi tidak memberi role, grant, atau keanggotaan secara otomatis. Seed tidak menimpa role yang sudah ada: role `siswa` lama yang kosong perlu diatur oleh administrator menjadi tepat tiga izin own sebelum akun siswa dapat dibuat. Pembuatan akun tersedia di `/pengaturan/akun-siswa` dengan `students.accounts.manage`; gunakan email dan kata sandi, lalu berikan kredensial secara privat kepada siswa. Status dan reset kata sandi tetap melalui Pengguna dengan izin akun masing-masing.

## Data model

### EuksVisit

One row per student visit to the health unit, and the single source of truth for every E-UKS statistic: the visit table, the per-student UKS history on Pantauan Kesehatan, the disease trend map, and the treatment statistics on the home page. No chart value is ever entered manually.

| Field | Notes |
|---|---|
| `studentId` | References the existing `Student`; student and class names are always read through this relation, never copied |
| `occurredAt` | `@db.Date` — a school date, not a timestamp |
| `complaint`, `treatment` | Free text; aggregation normalizes them (see below) |
| `followUp` | Optional |
| `recordedById` | The recording user, `SetNull` on delete so history survives account removal |
| `isSynthetic` | `false` for every real entry; `true` only for development test data |
| `notifyStatus` | `SENT` / `FAILED` / `SKIPPED`, or NULL for "never attempted" |
| `notifyAttemptedAt`, `notifySentAt` | Last attempt, and last attempt that actually delivered |
| `notifyRecipientName`, `notifyRecipientPhone` | Snapshot of who was messaged; teacher names and numbers change |
| `notifyError` | A sentence safe to display; never a stack trace |
| `notifySendLogId` | The `WhatsAppSendLog` row of the last attempt, when one exists |

Indexed on `occurredAt` and on `(studentId, occurredAt)` to serve both the chronological log and per-student lookups.

Every notification column is nullable and none of them were backfilled. Visits recorded before the feature existed genuinely were never notified, and `notifyStatus IS NULL` is a distinct state from `FAILED`: it is what makes the row's button read "Kirim" rather than "Kirim Ulang".

## Homeroom notification

The **Kunjungan UKS** mode at `/scan` selects a student by the same QR used for
attendance. It requires `scan.uks.use` plus `euks.visits.create`; it pauses the
scanner until the operator saves or cancels. Complaint, treatment and an explicit
follow-up are required. “Lainnya” requires details. The resulting text uses the
existing `EuksVisit.followUp`; older nullable entries remain valid.

`POST /api/scan/visits` creates the same EuksVisit used by the visit table and all
E-UKS statistics, and atomically links it to the ScanEvent. It is idempotent per
scan event plus payload fingerprint. Another genuine scan can create another
visit that day. Cancelled drafts create no visit. Notifications are automatic on
save for users with `euks.visits.notify`; otherwise the UI offers **Simpan
kunjungan** and states that notifying needs permission. The receiving homeroom is
derived and previewed. Notification permission is checked **before** writing for
both the existing visits API and the scan API. Delivery failures never roll back
a saved visit; the result distinguishes persistence from delivery, and links to
the existing E-UKS notification/retry controls when the user has read access.

The initial scan notification has a stable worker `eventKey=scan-visit:<visitId>`.
The worker claims it before transport, so HTTP retry/concurrent requests cannot
send it again. SENT results are reused. FAILED/PROCESSING claims are not deleted
or silently retried; uncertain delivery is shown for operator review. A crash
between persistence and notification requires replay of the same save or the
existing explicit notify action; there is no new autonomous notification queue.
A UKS visit never changes a student's attendance status automatically.

A UKS officer can send the visit to the student's homeroom teacher over WhatsApp, either while saving it ("Simpan & Kirim Notifikasi") or later from the visit table ("Kirim" / "Kirim Ulang").

**Recipient resolution is derived, never configured.** The chain is visit → student → the student's class → `SchoolClass.homeroomUser` → `User.phone`. This is the same homeroom relation attendance reporting uses; E-UKS stores no mapping and no phone number of its own, and the officer is never asked to pick a teacher. The number is read again on every attempt, so a number corrected in Data Master Guru takes effect on the next send without touching the visit.

**Phone normalization is centralized** in `lib/phone-number.ts` (`normalizeIndonesianPhone`). `08…` → `62…`, `+62…` → `62…`, `62…` unchanged, separators stripped; `+62` is never merely prepended, because the leading national `0` must be *replaced*. Anything that cannot be established as an Indonesian mobile number is rejected with a reason (`EMPTY`, `INVALID_CHARACTER`, `UNKNOWN_PREFIX`, `TOO_SHORT`, `TOO_LONG`) rather than guessed. Personal JIDs use `@s.whatsapp.net`, not the group `@g.us`.

**Blocked states are recorded as `SKIPPED`, not `FAILED`**, because their remedies differ: no active homeroom teacher (fix the class), missing or invalid number (fix Data Master Guru), WhatsApp disconnected (reconnect). The reasons and their sentences live in `lib/euks-notification.ts`.

**Sending is not editing.** It has its own permission, `euks.visits.notify`, checked separately even inside `POST /api/e-uks/visits` when `notify: true` — holding `euks.visits.create` does not authorize messaging a teacher's personal number. `PATCH` never notifies: sending a second message as a side effect of an edit would surprise a homeroom teacher with an unexplained repeat.

**Re-sending requires explicit confirmation**, and only after a message actually arrived (`requiresResendConfirmation`). Failed and skipped attempts put nothing on anyone's phone, so calling the next attempt a "resend" would mislead. The server deliberately does *not* refuse a second send — an officer whose first message sank in a chat, or whose teacher number was just fixed, must be able to try again.

The message text is rendered from the `EUKS_VISIT_NOTIFICATION` card's template, read fresh on every send, so a template edited under Komunikasi & Data → WhatsApp Otomatis applies to the next notification immediately. The transport is the existing worker; E-UKS opens no WhatsApp connection of its own. See `docs/features/whatsapp-automation.md`.

Every attempt is written to the shared audit trail as `EUKS_VISIT_NOTIFIED`, including the recipient and the number, whatever the outcome.

Because complaints are free text, `countVisitTerms()` in `lib/euks.ts` groups them case- and whitespace-insensitively, so "Pusing", "pusing" and "Pusing " count as one term. Ties sort alphabetically to keep chart order stable.

### StudentHealthMeasurement

One row per height/weight measurement, so growth is historical rather than a
"current height" field that overwrites its own past. `@@unique([studentId, measuredAt])`
prevents two measurements on the same school date.

| Field | Notes |
|---|---|
| `studentId` | References the existing `Student`; cascade delete |
| `measuredAt` | `@db.Date` — a school date |
| `heightCm`, `weightKg` | `Decimal(5,1)`; converted with `Number()` before crossing to client components, because Prisma `Decimal` is not serializable |
| `note` | Optional |
| `recordedById` | `SetNull` so history survives account removal |
| `isSynthetic` | `false` for every real entry; `true` only for development test data |

**IMT is always derived, never stored.** `calculateBmi()` computes kg/m² on read,
so a corrected height or weight can never leave a stale IMT behind. It returns
`null` for non-positive inputs instead of `Infinity`/`NaN`.

### Synthetic data markers

`EuksVisit.isSynthetic`, `StudentHealthMeasurement.isSynthetic`, and
`Student.syntheticDemographics` are `false` by default, so all existing and all
real data is marked real without a backfill. They exist only so the
development-only generator can be cleaned up selectively, and are never set by
the application UI or by `prisma/seed.ts`. Application queries deliberately
ignore them: local test data must exercise the same code paths as real data. See
[Development and verification](../operations/development.md).

The relational content collections for carousel/pengurus/fasilitas are introduced
by the following phases and documented here as they land.

## Nutrition status (BMI-for-age)

Classifying a school-age child uses **BMI-for-age (IMT/U)**, never the adult BMI
cut-offs (18.5/25/30), which are clinically wrong for children.

Two official sources, both stored in `lib/data/bmi-for-age-reference.json`:

| Part | Source |
| --- | --- |
| L/M/S values (z-score) | WHO Growth reference 5-19 years, BMI-for-age |
| Category cut-offs | Permenkes RI No. 2/2020, Tabel 15 (boys) & 16 (girls) |

The two agree: all 336 rows of the Permenkes tables were recomputed from the WHO
L/M/S values and matched within 0.051 BMI — half the 0.1 rounding unit of the
printed table. `tests/bmi-for-age.test.ts` re-checks every row on each run
against `tests/fixtures/permenkes-imt-u.json`, extracted straight from the
Permenkes PDF, so a corrupted dataset fails the suite rather than silently
shifting a category.

Cut-offs per Permenkes 2/2020 for ages 5-18: `< -3 SD` gizi buruk, `-3..< -2 SD`
gizi kurang, `-2..+1 SD` gizi baik, `> +1..+2 SD` gizi lebih, `> +2 SD`
obesitas. Boundary values sit in the *upper* band (exactly -2 SD is gizi baik).

`nutritionStatus()` returns a discriminated union — `{ kind: "known", category,
z, ageMonths }` or `{ kind: "unknown", reason }` — so a caller cannot forget the
unresolved case. The reasons are specific (`no_measurement`, `no_birth_date`,
`no_gender`, `age_out_of_range`) so the card names the missing input instead of
showing a dash. Age outside 5-19 years is never extrapolated.

Age comes from `ageInMonths()` at the measurement date, counted in full months
so a birthday later in the month does not round up. Category colour is mapped
once in `nutritionCategoryTone` so the card and any future table cannot disagree.

## School nutrition summary (home page)

The `/e-uks` home page carries a **Ringkasan Status Gizi Siswa** section that
answers "what is the nutritional state of the school" without opening students
one at a time.

**The dashboard uses the latest valid health measurement per student, never
every historical measurement.** A student examined four times counts once, so
frequently-checked students do not outweigh the rest. The snapshot resolves the
latest row per student in SQL (`LEFT JOIN LATERAL … ORDER BY measuredAt DESC,
createdAt DESC, id DESC LIMIT 1` in `readSchoolNutritionSnapshot()`,
`lib/server-euks.ts`), one query for the whole school, with `createdAt`/`id` as
the deterministic tie-breakers for several rows on the same date. Active students only (`Student.active`), so
alumni cannot drag the figures.

Classification reuses `nutritionStatus()` — the same BMI-for-age resolver and
the same Permenkes/WHO reference described above. There is no second algorithm
and no adult cut-off anywhere in the dashboard; `tests/euks-nutrition.test.ts`
asserts the aggregate categories equal what `nutritionStatus()` returns for the
same input, including a case where a child is *gizi baik* at an IMT the adult
scale would call underweight.

A student is **measured** only when the latest row classifies. Everything else
is counted as not-yet-measured and broken down by the resolver's own reason
(`no_measurement`, `no_birth_date`, `no_gender`, `age_out_of_range`), so missing
demographics never silently inflate a category. Percentages of the categories
use measured students as the denominator; coverage uses the full roster.

`lib/euks-nutrition.ts` is deliberately Prisma-free. The server builds the
snapshot as **per-class buckets** — five counts plus a student total per class,
not one row per student — and the client component re-aggregates those buckets
for the grade filter. So the browser receives ~27 small objects instead of 840
student rows, and switching Semua/VII/VIII/IX re-renders without a request.

"Perlu perhatian" is derived (`ATTENTION_NUTRITION_CATEGORIES` = every category
whose `nutritionCategoryTone` is not `ok`), never a hand-written list, so adding
a category cannot leave it stale. Class ordering follows the existing
`compareClassNames()`. Category colours live in `--gizi-*` tokens in
`globals.css` rather than `--chart-*`, which is a deliberate greyscale in dark
mode and would render every category identical.

### Per-class heatmap

The per-class breakdown is a **heatmap** (`EuksNutritionHeatmap`,
`components/e-uks/euks-nutrition-heatmap.tsx`): one row per class, five category
columns plus a `Terukur` column. It replaced a 100% stacked bar per class,
because the question this page answers is "which class stands out on a given
category" — across 27 classes, comparing one category on stacked bars means
comparing segments that all start at different offsets, whereas a matrix column
is already a direct comparison.

The matrix is built by `nutritionHeatmap()` in `lib/euks-nutrition.ts`; the
component renders and never computes a percentage itself. **The two column kinds
use different denominators on purpose**: category cells divide by the class's
*measured* students (so a class does not look healthy merely because half of it
was never weighed), while the `Terukur` cell divides by the class roster,
because there the point *is* data completeness. A class with zero measured
students renders `–` rather than `0,0%`, since its categories have no
denominator at all.

Colour strength is normalised **per column against that column's own maximum**,
not against 100%. In real data *Gizi baik* sits in the tens of percent while
every other category is single-digit; normalising to 100% would wash out every
column except one and destroy the between-class pattern the heatmap exists to
show. Cells at zero get no tint; non-zero cells have a floor of `MIN_CELL_INTENSITY`
so a small value still reads as present.

Cell text uses the theme foreground and the colour sits in a separate layer
behind it, so contrast survives both themes and any tint level — measured at
162 cells, worst ratio 6.06 (light) and 5.14 (dark), all above WCAG AA. On
narrow viewports the table keeps its column widths and scrolls horizontally
inside its own container rather than being squeezed until numbers clip.

There is **no freshness rule**: the section shows the latest measurement date
and coverage, and never labels data "expired", because the project has no
owner-approved medical validity period. Raw IMT stays on
`/e-uks/pantauan-kesehatan`; a school-wide IMT average is intentionally absent,
as it is meaningless across mixed ages and sexes.

Access is `euks.measurements.read`, the same permission that guards Pantauan
Kesehatan Siswa. Without it the snapshot query never runs — the gate is in the
server component, not a hidden element.

Each class name in the first column is a link to
`/e-uks/pantauan-kesehatan-kelas?classId=<id>` (`classMonitoringLink()`), so the
heatmap doubles as the drill-down entry point. Only the class name is a link,
not the whole row or the coloured cells: a fully clickable chart hides where the
target actually is, and the name is the one element that reads as a class
identity. It is a real `<a>` — keyboard focusable, with hover/focus styling and
a `title` — and it always carries the stable `classId`, never the class name.

## Printed report (Cetak Laporan)

The `/e-uks` home page can print its two summaries — Ringkasan Status Gizi Siswa
and Ringkasan Kunjungan UKS — as an A4 landscape report. Landscape is required
by the per-class heatmap: seven columns do not fit a readable portrait page.
Printing is browser-side `window.print()`; no PDF library and no server-side
renderer was added, and no report API exists.

`EuksReportProvider` (`components/e-uks/euks-report-print.tsx`) wraps the page
content, holds the selected scope, and renders `EuksPrintLayout` through
`createPortal` into `.euks-print-portal`. The portal is `display: none` on
screen, so the normal desktop and mobile layout is untouched; `@media print`
hides `body > *:not(.euks-print-portal)` and shows only the report. The printed
part is chosen by setting `data-euks-print` to `all`, `nutrition` or `visits` on
`<html>` before `window.print()`, and CSS hides the section that was not asked
for. `EuksPrintMenu` sits in the Ringkasan Status Gizi header next to "Lihat
Pantauan Kesehatan", built from the existing `Menu` primitives and the lucide
`Printer` icon.

**The report re-lays out the same data; it never re-fetches and never
recomputes.** `app/e-uks/page.tsx` already loads every figure server-side and
passes it to both the screen components and the provider, so the print layout
contains no aggregation logic and cannot drift from the dashboard. The grade
filter is shared the same way: `EuksNutritionDashboard` reads the scope from the
report context and falls back to local state, so `Cakupan` in the report header
always matches what the user is looking at.

Print CSS lives in the single `@media print` block in `app/globals.css`. It
forces `print-color-adjust: exact` — nutrition category colour is information,
not decoration — and pins the E-UKS and nutrition tokens to their light-theme
values, because a report printed from dark mode would otherwise lay down full
pages of ink. Those pinned values must stay identical to `:root`; a divergence
would mean two different colour meanings for the same category. Colour is never
the only channel: every cell, slice and bar also prints its count and
percentage, so a grayscale printout stays readable.

Pagination is declarative. `.euks-print-section + .euks-print-section` carries
`break-before: page`, which is what makes Ringkasan Kunjungan start on a fresh
page under "Semua Laporan"; the heatmap repeats its header with
`display: table-header-group` and keeps rows whole with `break-inside: avoid`.
The report is allowed to run to several pages — nothing is scaled down to force
a single sheet, because an unreadable one-page report defeats its purpose. All
E-UKS charts are plain inline SVG, so they print without a rasterisation step.

## Pantauan Kesehatan Kelas (per-class monitoring)

`/e-uks/pantauan-kesehatan-kelas` is the aggregation level between the E-UKS
home page (all classes) and Pantauan Kesehatan Siswa (one student). It answers
"how is this class doing, and who needs attention" and then hands off to the
existing per-student page.

Access is `euks.monitoring.read`. The permission already existed and is
semantically exact — no new permission was registered. As with the rest of
E-UKS, failing the check means the class query never runs.

### URL is the source of truth

Every piece of view state lives in the query string, parsed by
`readClassMonitoringView()` in `lib/euks-class-navigation.ts`:
`classId`, `periode`, `from`/`to`, `q` (search), `gizi`, `jk`, `perhatian`,
`urut`, `desc`. Unknown or malformed values fall back to defaults instead of
erroring, and an unknown `classId` renders the class-not-found notice with the
selector still usable, rather than a 404. Consequences: a refresh keeps the
selection, the URL can be shared, and returning from a student restores the
exact table the officer left.

With no `classId` the page renders only the heading, the selectors and "Pilih
kelas untuk melihat ringkasan kesehatan siswa." — no skeleton dashboard of
empty cards.

### Period

The period filter reuses the canonical trend granularities
(`TREND_GRANULARITIES` in `lib/attendance-trend.ts`: `harian`, `mingguan`,
`bulanan`, `semester`) together with `defaultRange()` and the school's semester
start setting. No new academic-year or semester concept was introduced. Default
is `bulanan`. If `semester` is selected while no semester start is configured,
the page falls back to `bulanan` rather than producing an empty range.

The period scopes sick days, sick trend, UKS visits, visit trend and top
complaints. It deliberately does **not** scope anthropometry: height, weight,
IMT and nutrition status always come from each student's latest valid
measurement, because a "sum of IMT over a period" is meaningless.

### Data and query shape

`readClassMonitoring()` in `lib/server-euks.ts` fetches everything in **four
queries total, independent of class size** — never `readStudentMonitoring()` in
a loop:

1. the class row (id, name);
2. one raw SQL `LEFT JOIN LATERAL` returning every active student with their
   latest valid measurement (the same lateral pattern as the school snapshot,
   with `databaseSchema`-qualified tables and the same
   `measuredAt DESC, createdAt DESC, id DESC` tie-breaker);
3. `Attendance` rows with status `SAKIT` in range, joined through
   `attendanceDay.date`;
4. `EuksVisit` rows in range.

Only the fields actually rendered are selected; no photos or blobs. No E-UKS
copy of Student/SchoolClass exists — the database stays the source of truth, and
no summary table caches chart numbers.

Aggregation itself lives in `lib/euks-class-monitoring.ts`, a pure module with
no Prisma and no React, so it is unit-testable and shared between the server
component and the client dashboard.

### Perlu Perhatian

The count in the summary band is a clickable dialog listing every flagged
student with **all** their reasons spelled out. There is deliberately no health
score or risk index — only signals that already have data and logic in the app:

- nutrition status is `Gizi buruk`, `Gizi kurang`, `Gizi lebih` or `Obesitas`
  (derived from `nutritionCategoryTone`, not a hand-written list);
- a sick streak of 3 days or more in the period, computed with the canonical
  `lib/sick-streak.ts` helper, so holidays follow existing rules;
- data that cannot be assessed: no measurement, no birth date, no gender, or age
  outside the reference range.

Each entry links straight to that student's detail page.

### Visualisations

All four are inline SVG or CSS, consistent with the rest of E-UKS; no chart
library was added. Every one of them uses the shared tooltip described under
[Chart tooltips](#chart-tooltips).

- **Distribusi Status Gizi** — 100% stacked horizontal bar. Percentages divide by
  the *whole class*, including `Belum dapat dinilai`, so the unassessed share
  stays visible instead of being hidden by a measured-only denominator (this is
  the opposite choice from the home-page heatmap, and for the opposite reason:
  here completeness is part of the class picture). Categories come from the
  canonical IMT/U resolver; clicking a category filters the student table.
- **Tren Ketidakhadiran karena Sakit** — one column per bucket, day count and
  unique-student count in the tooltip, plus a note on how many students hit the
  sick-streak threshold. Empty buckets are rendered as zero-value columns, not
  skipped. Column heights come from a CSS grid whose bar row is `1fr`: a flex
  `items-end` wrapper leaves columns at content height, so percentage bar
  heights resolve to 0px and only the zero markers stay visible. Bars are
  floored at 8% of the plot so a single sick day still reads as a bar, and when
  all buckets are zero the card shows an explicit empty state instead of a
  flat axis. Bars use the warm `--chart-4` amber rather than the informational
  blue of the visit trend: sick absence is a "needs attention" signal, and
  reserving red for genuine errors keeps the two readable apart. The active bar
  gains a tinted track plus a full-opacity fill, so the state survives
  greyscale printing and colour-blind viewing.
- **Tren Kunjungan UKS** — area/line chart scoped to the selected class only.
  Each bucket carries a visible dot; hit areas span the full plot height so a
  nearest-x hover never requires aiming at the 6px dot itself.
- **Keluhan Terbanyak** — horizontal ranking of complaints exactly as recorded.
  No synonym or medical mapping is applied; `ISPA` and `batuk pilek` stay
  separate unless the canonical complaint list says otherwise.

### Kelengkapan Data Kesehatan

Reported with the canonical reasons kept distinct (`no_measurement`,
`no_birth_date`, `no_gender`, `age_out_of_range`) rather than collapsed into a
single `–`. The point is that "we have not measured this student" and "this
student's age is outside the reference" require different follow-up from the UKS
officer.

### Student table and drill-down

`Data Kesehatan Siswa — <class>` lists number, name, L/P, age, sick count, UKS
visits, height, weight, IMT, nutrition status, and **Terakhir Diukur** — the
measurement date is mandatory, because height/weight/IMT without a date can
mislead. Nutrition status is a text badge, never colour alone. Search, nutrition
filter, gender filter, attention-only toggle and sorting all write to the URL.
On narrow screens the table scrolls horizontally inside its container.

Each row exposes two ways into the student page: the **name itself is a link**
and the row keeps its **Lihat Detail** button. Only the name is clickable, not
the whole row — the row carries other controls, and a fully clickable row makes
table interaction ambiguous. Both use the stable `studentId`, never the name,
and both go to the existing
`/e-uks/pantauan-kesehatan?classId=…&studentId=…&returnTo=…`. No second student
detail page was created. `returnTo` carries the full class-page URL, so the
student page shows `← Kembali ke VII A` and returns to the same period, filters
and sorting.

Scroll position survives the round trip without any scroll-state store: each
`<tr>` carries `id={studentRowAnchor(studentId)}` (`siswa-<id>`), and the name
link appends that as a fragment to `returnTo`. Coming back, the browser's native
anchor handling puts the student that was opened back into view instead of
dumping the officer at the top of the charts.

`returnTo` is validated twice: `safeReturnPath()` rejects absolute URLs, schemes,
protocol-relative `//host`, backslashes and control characters, and
`safeClassReturnPath()` additionally requires the path to be the class
monitoring route itself. Internal-only is not enough — otherwise a crafted link
could point the back button at an unrelated internal page. Anything else yields
no back button at all.

### Printing the class report

The page header carries a `Print` button (`EuksClassPrintAction` in
`components/e-uks/euks-class-print.tsx`) that prints the whole class report as
**A4 portrait**. The button is not rendered at all when no class is selected, or
when the `classId` is unknown: the component receives `summary` and returns
`null` for a null summary, so an empty report cannot be printed. That matches
the page, which already shows nothing but the selectors until a class is chosen.

Orientation is per-document, not global. The E-UKS home report is landscape
because of its heatmap; this report is portrait. Both coexist through a named
page — `@page euks-portrait { size: A4 portrait }` applied via
`.euks-print-root[data-print-doc="class-monitoring"] { page: euks-portrait }` —
rather than one report overriding the other's `@page`.

The report reuses the existing print scaffolding: the same
`.euks-print-portal` portal, hidden on screen and revealed by the shared
`@media print` block that hides `body > *:not(.euks-print-portal)`. Sidebar,
topbar, filter dropdowns and the Print button itself therefore disappear from
the paper without being tagged individually.

`summary` passed to the print document is the same object the dashboard
renders, so printed figures cannot drift from the screen. The document adds no
query, no aggregation and no nutrition threshold of its own. Two deliberate
differences from the screen:

- **The student table prints every student in the class**, ignoring the table's
  search, filters and sort order. Those controls are on-screen lookup tools; a
  class report filed as a school document has to be complete.
- **Trend charts print as labelled horizontal bars**, not as the on-screen SVG
  columns. Paper has no tooltip, so each bucket carries its own number and the
  report stays readable even photocopied in grayscale.

Filter dropdowns are not printed as controls. Their selected values appear
instead in the report header — class name, period label with the resolved date
range, and the print timestamp in the school time zone. The school name comes
from `readSchoolName()`, never hardcoded. The timestamp is captured on click
rather than at render, which keeps it a true print time and avoids a hydration
mismatch.

Nothing is written: printing is `window.print()` only, with `afterprint`
clearing the scope attribute. Access control is unchanged — the report is
rendered from data the page already loaded under `euks.monitoring.read`, and no
print endpoint exists.

## Pantauan Kesehatan Siswa — printing

`/e-uks/pantauan-kesehatan` prints one student's whole health record as **A4
portrait** via `EuksStudentPrintAction`
(`components/e-uks/euks-student-print.tsx`). The button lives in the page
header and is not rendered while no student is selected, so an empty record
cannot be printed. It reuses the `.euks-print-portal` scaffolding and the
`euks-portrait` named page introduced for the class report.

The printed document reuses `EuksBmiChart` and `EuksKmsChart` directly instead
of redrawing them. Both are pure `viewBox` SVG, so they scale to the paper width
with no rasterising and no library; `.euks-print-chart svg` caps their height so
a chart cannot push its own card onto a second page, and
`.euks-print-chart-card` keeps heading, curve and point table together.

Every chart is followed by its own value table — measurement dates with height,
weight and IMT, and KMS points with age, height, z-score and SD band. A curve
alone is not a document: the reader of a printed record needs the numbers that
produced it, and the table is also what keeps the report meaningful in
grayscale.

Permission flags (`canMeasurements`, `canSickAbsences`, `canVisits`) are passed
into the print document and gate the same sections they gate on screen.
Printing therefore cannot reveal a section the user is not allowed to see, and
no print endpoint exists. The class and student selectors are never printed as
controls; their values appear as the report identity instead.

## Riwayat Kunjungan UKS — printing

`/e-uks/riwayat-kunjungan` prints the visit log as **A4 landscape** via
`EuksVisitPrintAction` (`components/e-uks/euks-visit-print.tsx`). It keeps the
global landscape `@page` rather than the `euks-portrait` named page: the table
carries three free-text columns (complaint, treatment, follow-up) that need
width, not height.

The report prints the **entire** log the page loaded, not a filtered or paged
subset — an archived document must be complete. `readEuksVisits` already
returns every visit newest-first, so the printed period label is derived from
the first and last row rather than from a second query.

The summary band and the top-complaint list are computed from the rows being
printed, so the document and its own table can never disagree. `table-layout:
fixed` with `overflow-wrap: anywhere` keeps long free text inside the paper,
and `display: table-header-group` repeats the column header on every sheet —
necessary here because a full log runs to dozens of pages.

Operational columns are deliberately absent from the print: the notification
status and the action buttons are tools for working the list, not part of the
health record.

## Printing the guide

`/e-uks/panduan` prints as **A4 portrait** via `EuksGuidePrintAction`
(`components/e-uks/euks-guide-print.tsx`). Unlike every other E-UKS report it
does **not** build a separate print portal: the guide is long, static prose
that is already laid out as a document, and copying it into a portal would mean
maintaining two divergent copies of the same text. The page is printed in
place, and the print CSS hides the application shell (`aside`, the sticky
mobile header, sheet overlays) under `html[data-euks-print-page="guide"]`
instead.

`<details>` panels are opened from JavaScript on `beforeprint` and closed again
on `afterprint`. This is not a stylistic choice: CSS cannot make the contents
of a closed `<details>` print in Chrome — `display: block` on its children is
ignored — and the technical calculation panel is part of the guide, not screen
decoration. Only panels the code opened itself are closed again, so a panel the
reader opened stays open.

The print stamp is written straight into the DOM inside the `beforeprint`
handler rather than through React state: the print dialog blocks before React
can re-render, so a state update made there would never reach the paper. The
header and stamp elements are `display: none` on screen and only revealed by
the print stylesheet.

Because the listeners are bound to `beforeprint`/`afterprint`, pressing Ctrl+P
produces exactly the same document as the button.

## Chart tooltips

Every E-UKS chart is hand-drawn SVG or CSS, so there is no library tooltip to
configure. What is shared is `lib/chart-tooltip.ts` (pure arithmetic, unit
tested) plus `components/e-uks/chart-tooltip.tsx` (the visual card), used by the
visit trend, the nutrition donut, the class visit trend, the class nutrition bar,
the sick-absence bars, the IMT chart and the KMS chart.

Positions are expressed as **ratios** of the drawing box, never pixels. An SVG
`viewBox` scales linearly with render width, so a ratio points at the right spot
at any screen size without measuring the DOM — and no measurement means no
layout shift. `tooltipPlacement()` flips the card below the point in the top
third and pins it to the left or right edge within 18% of a side, which is what
keeps it inside the card on the first and last month.

The card itself is absolutely positioned HTML inside a `relative` wrapper, not
`<text>` inside the SVG: HTML text keeps browser font sizing and wrapping,
whereas SVG text scales with the `viewBox` and changes size with the parent card.
It is `aria-hidden` on purpose — each point or bar already carries the same
reading in an `aria-label` or `<title>`, so screen readers must not hear it
twice.

Interaction is uniform: hover, keyboard focus and tap all open the same tooltip,
and hit targets are deliberately larger than the visible mark (full-height
columns for nearest-x line charts, `r=12` circles for scatter points). On touch
devices a browser fires `pointerleave` immediately after `touchend`, which would
close a tooltip the moment a finger lifts; `isMousePointer()` ignores leave
events from non-mouse pointers, so a tap keeps its tooltip until the next tap
moves it. Legends are interactive where they exist (donut and class bar): hover,
focus or tap on a legend row emphasises the matching segment and opens its
tooltip, which is how thin slices stay reachable.

## IMT chart (BMI-for-age zones)

`/e-uks/pantauan-kesehatan` plots the student's IMT over time on top of the
**IMT/U nutrition zones** for that student. `lib/euks-bmi-chart.ts`
(`buildBmiChart()`, pure, unit tested) turns the measurement series plus birth
date and gender into chart points and zone segments;
`components/e-uks/euks-bmi-chart.tsx` only draws them.

**Child cut-offs are not constant, so the zones are a time series.** The
-3/-2/+1/+2 SD boundaries depend on sex and on the age at each measurement
date, therefore they are drawn as curves, never as fixed horizontal lines, and
the adult 18.5/25/30 cut-offs appear nowhere.

The zones are a **staircase, one step per age month**. Permenkes classifies on
completed age in months, so the boundary genuinely holds for a whole month and
jumps on the month anniversary. Interpolating between months would look
smoother but would no longer be the exact threshold that judged the student —
the one contradiction this chart exists to prevent.

**One source of truth.** Point categories come from `nutritionStatus()` and the
zone boundaries from `bmiThresholdsAt()` / `bmiReferenceCurves()`
(`lib/bmi-for-age.ts`), both built on the same WHO L/M/S table and Permenkes
cut-offs. The chart, its tooltip badge and the status card therefore cannot
disagree about the same measurement. `BMI_SD_LINES` is the drawn-boundary list
and mirrors `categorizeZScore()`.

Zone fills use the shared `nutritionCategoryColor` tokens at 8-12% opacity, so
the colours match the donut, the heatmap and the class bar, and the student's
own line stays the dominant mark. Point markers take their category colour;
a point without a category keeps the neutral primary colour rather than
implying a status that was not computed. Boundaries are thin dashed lines
labelled `-3/-2/+1/+2 SD` at the right edge, and the legend below the chart
names all five categories — colour is never the only carrier of meaning. The
legend wraps, and the labels scale with the `viewBox`, which is what keeps the
chart usable on a phone.

The tooltip shows date, IMT with its category, the z-score from the existing
calculator (`formatZScore`), height/weight and age. The z-score row is omitted
rather than approximated when the status is unknown.

The Y domain spans every student point **and** every boundary with ~1.5 IMT of
head- and foot-room, so the gizi buruk and obesitas zones are never clipped
into a sliver.

When birth date or gender is missing, or the age falls outside the 5-19 year
reference, the IMT line still renders and a short note names the missing input
(`zonesUnavailable` carries the same `NutritionUnknownReason` values used
everywhere else). A single measurement is padded half a year each side so its
zones have width.

## KMS chart (height-for-age)

`/e-uks/pantauan-kesehatan` plots the student's height against the WHO
height-for-age reference bands, matching wireframe 06.

L/M/S values come from **WHO Growth reference 5-19 years, Height-for-age**
(`lib/data/height-for-age-reference.json`), cross-checked against the computed
SD columns shipped in the same WHO workbook — 2352 points, worst gap 0.0005 cm.
`tests/height-for-age.test.ts` re-runs that comparison against
`tests/fixtures/who-height-for-age.json` on every test run.

Permenkes 2/2020 is **not** used here: its height-for-age tables (Tabel 3 and
10) stop at 60 months, so they cannot cover secondary-school students. There is
therefore no Permenkes category for this indicator, and the chart deliberately
assigns **no status label** — it draws the reference bands and the student's
points, nothing more. Judging growth is a clinician's call, not an attendance
app's.

`lib/lms.ts` holds the LMS formula once; both BMI-for-age and height-for-age
call it, so the bands on the chart and the z-score behind a category can never
diverge. A point sitting between the median and -1 SD is exactly a point whose
z-score is between 0 and -1.

### Gender-aware reference curve

The reference dataset holds separate L/M/S tables for `LAKI_LAKI` and
`PEREMPUAN`, so the median line, every SD band and the z-score behind each point
all move with the student's gender — nothing about the curve is cosmetic.
`Student.gender` is nullable, so `resolveKmsReference()` in `lib/kms.ts` decides
which table is drawn: the student's own gender when present, otherwise
`KMS_FALLBACK_GENDER` flagged as a fallback.

When gender is missing the card says so in words ("Jenis kelamin siswa belum
diisi…") and offers a temporary curve selector. That selector is **view-only**:
it never writes to the student record, and a stored gender always wins over it,
so a student whose gender is filled in cannot be shown the wrong curve from
client state.

Because the curve differs materially by gender, the card header carries a
`Kurva rujukan: Laki-laki` / `Perempuan` badge — blue for boys, rose for girls —
instead of hiding that fact in the subtitle, and `kmsReferenceLabel()` therefore
names only the indicator and the WHO table. The gender is always written out, so
the distinction never depends on colour alone; a fallback curve is marked
`(sementara)` on the badge itself. The header wraps, so on a phone the badge
drops to its own line rather than squeezing the title.

### Point details

`toKmsPoints()` attaches the age label, z-score and SD band to each measurement
using the same `heightZScore()` that draws the bands, so the panel can never
contradict the picture. Points outside the 5-19 year table report "umur di luar
tabel rujukan" rather than an extrapolated number.

Each point is a focusable `role="button"` with `aria-pressed`: hover (or focus)
shows a compact tooltip, click/tap selects it, and the detail panel below the
chart carries the full reading — date, age, height, SD band with z-score, and a
positional sentence. The panel is the primary surface on touch devices, which
have no hover. Because points can sit ~10px apart on a phone, hit targets stay
moderate (r=12) and the panel adds prev/next buttons so every measurement stays
reachable even when dots overlap. The band sentences stay descriptive
("Berada di dalam pita rujukan WHO"), never diagnostic.

### Sick-absence table

The sick-absence table on `/e-uks/pantauan-kesehatan` reads from `Attendance`
rows with status `SAKIT`. It owns three behaviours worth knowing:

**Consecutive-day counting.** `lib/sick-streak.ts` numbers each row with its
position inside its own run — the first sick day is 1, the next 2, and so on —
so the column reads "which sick day in a row is this", and the most recent row
shows how long the current run has reached. It is deliberately not the run's
total length repeated on every row: that made a run's first day already display
its final size, which reads as though the student had been sick that long from
the start.

Runs treat school holidays as if they did not exist: sick on the 7th, 8th and
10th with the 9th resolving to a holiday numbers them 1, 2, 3. Holidays come
from `lib/server-holidays.ts`, so all three calendar kinds apply — including a
recurring Sunday rule and a `SCHOOL_DAY` override that turns a holiday back into
a school day. Weekdays are not skipped on their own: this school teaches on
Saturday, and if Sunday should bridge two illnesses it must be entered as a
recurring holiday in Pengaturan rather than assumed here. A gap wider than `MAX_HOLIDAY_GAP`
consecutive holidays never joins two runs, so a long school break cannot merge
illnesses months apart. Day one is deliberately left unhighlighted; colour is
reserved for runs that need attention, red from the third day up.

**`Attendance.followUp`.** The school follow-up column is a nullable column on
`Attendance`, separate from `note`. `note` holds what the parent or student
reported; `followUp` holds what the school did about it. Existing rows stay
`NULL` until someone fills them in.

**In-place editing.** `PATCH /api/e-uks/sick-absences/[attendanceId]` updates
only `note` and `followUp`, and refuses rows whose status is not `SAKIT`.
Status, date and class are intentionally not editable here: changing them moves
attendance totals, which belongs on Input Absensi where the holiday, future-date
and class-scope checks live. The Edit button links to
`/absensi/input?classId=…&date=…&siswa=…` using the class recorded on that
attendance day, not the student's current class, so a student who changed
classes still lands on the register that holds the row. `siswa` carries the
student's name so the attendance search box arrives pre-filled and the register
is already narrowed to that child. Permission is `euks.edit` rather than
class ownership, because a UKS officer who is not a homeroom teacher still needs
to record follow-up.

### Select triggers must map value to label

Base UI's `Select.Value` renders the raw `value` unless it is given a render
function. With CUID ids as option values, a bare `<SelectValue />` shows
`cmrgmf4mk000c3stmnx5ff25t` instead of `VII A`. Every select in this module
passes a lookup function, matching the pattern already used in
`components/dashboard/dashboard-header.tsx`:

```tsx
<SelectValue placeholder="Pilih kelas">
  {(value: string) => classes.find((o) => o.id === value)?.name ?? "Pilih kelas"}
</SelectValue>
```

The dropdown panel is sized to the trigger (`w-(--anchor-width)`), so a narrow
trigger clips long student names in the list. The selector column is `sm:max-w-md`
and both triggers are `w-full` so full names fit.

### Settings content

`/e-uks/pengaturan` (ADMIN only) owns four pieces of content, all additive
tables created by `20260911160000_add_euks_settings`:

| Model | Shape | Notes |
|---|---|---|
| `EuksProfile` | Singleton, id `"default"` | Name, location, description. Follows the `BosSetting` pattern; all fields nullable until an admin fills them |
| `EuksOfficer` | List | `userId` is nullable: officers may be a `User` (teacher) or a manually typed student/outsider. `onDelete: SetNull` plus a stored `name` keeps the roster readable after an account is removed. Optional 9:16 portrait photo |
| `EuksFacility` | List, unique `slug` | An informational list for the home page, not stock control — inventory belongs to Sarpras. Optional 4:3 cover photo |
| `EuksComplaintOption` | List, unique `slug` | Standard complaint spellings offered on the visit form |

Facilities and complaint options reuse the BOS category rules: a case or
whitespace variant revives the existing row instead of creating a duplicate,
and renames are rejected with 409 when they would collide with another row.

Officers and facilities support full CRUD. Toggling and deleting are
deliberately different actions and both are offered: the switch sets `active`
(the row stays, it just stops showing on Halaman Utama), while delete removes
the row permanently behind a confirmation dialog. Deleting an officer removes
only the `EuksOfficer` row — the linked teacher account is never touched,
because UKS membership is a relation, not ownership. Complaint options remain
deactivate-only, since deleting one would orphan nothing but also gains
nothing: visit history stores complaint text, not a reference.

Edit and delete live behind a `⋮` menu (`components/ui/menu.tsx`, a thin
wrapper over Base UI `Menu`) rather than inline icons, so a row stays readable
at a photo thumbnail, name, role, reorder arrows, and toggle.

### Settings photos

Officers and facilities each carry one optional photo, stored as
`photoData` / `photoMimeType` / `photoUpdatedAt` on their own row by
`20260912100000_add_euks_settings_photos`. All three columns are nullable with
no backfill: rows created before the feature simply have no photo and render a
placeholder.

Bytes live in the row rather than on disk, following `User.photoData` and
`SarprasPhoto`. That choice answers the file-handling questions structurally
instead of procedurally — there are no filenames to collide, no orphans when a
photo is replaced (the update overwrites the same columns) or when a record is
deleted (the bytes go with the row), no upload directory to mount in
VPS/Docker, and no path to traverse.

An officer photo is stored on `EuksOfficer`, never on the linked `User`.
Changing the roster photo of a teacher must not change that teacher's own
profile picture; the UKS module holds overrides, and it never writes to an
account.

| Endpoint | Method | Access |
|---|---|---|
| `/api/e-uks/officers/[officerId]/photo` | `GET` serve, `PUT` upload/replace, `DELETE` clear | GET `euks.view`; writes ADMIN |
| `/api/e-uks/facilities/[facilityId]/photo` | `GET` serve, `PUT` upload/replace, `DELETE` clear | GET `euks.view`; writes ADMIN |

`DELETE` clears the photo only and leaves the entry in place, so an admin can
return a row to the placeholder without recreating it.

The accepted type is decided by `detectProfilePhotoType()` on the file's magic
bytes, not the client's `Content-Type`, and the size limit comes from the
`euks.officer.photo` / `euks.facility.photo` / `euks.hero.image` upload slots
(2 MB by default, admin-configurable) checked on the request body before the
form is parsed — a client-declared header cannot talk past either. See
[Upload architecture](../architecture/uploads.md).

`lib/image-resize.ts` crops cover to the target ratio and shrinks the longest
edge to 1280 px in the browser before upload, so a 4000 px phone photo does not
have to be rejected for size. It degrades to the original file if the browser
lacks `createImageBitmap`, leaving the server checks to decide. The crop is
cover-to-centre precisely because the display uses `object-cover` — preview and
stored result then frame identically.

Photo URLs come from `euksOfficerPhotoUrl()` / `euksFacilityPhotoUrl()`, which
return `null` when `photoUpdatedAt` is null (so a photoless row renders the
placeholder instead of requesting a certain 404) and otherwise append
`?v=<timestamp>` so a replaced photo appears immediately rather than after the
browser cache expires. List queries select `photoUpdatedAt` only, never the
blob.

Upload is a second request after the row exists. If it fails, the officer or
facility is still saved without a photo and the toast says so — the failure
mode is a complete row missing a picture, never a half-written record.

The officer display name prefers the linked account's current name, so
renaming a teacher does not leave a stale roster; the stored `name` is only
the fallback for manual entries and deleted accounts.

Editing a complaint option never rewrites complaints on visits already
recorded — history must keep showing what was actually written at the time.

`EuksComplaintOption` is offered through a native `<datalist>` on the visit
form, so it suggests standard spellings without blocking free text. An empty
list changes nothing: the field behaves exactly as it did before.

`euksSlug()` in `lib/euks-settings.ts` is the same normalisation the trend
aggregation uses, and a test asserts the two stay identical. If they diverged,
a complaint could pass as new on the form yet merge in the statistics.

### Home page composition

`/e-uks` is a landing page, not a dashboard: hero → pengurus → fasilitas →
ringkasan status gizi → insight → CTA. Statistics are kept in full but moved
below the identity sections, because a school profile page that opens with
counters reads as an admin screen. The nutrition summary follows the same rule —
it sits under the identity sections, and only for holders of
`euks.measurements.read` (see [School nutrition summary](#school-nutrition-summary-home-page)).

`EuksHeroImage` holds the hero slideshow, added by
`20260912110000_add_euks_hero_images` together with the nullable
`EuksProfile.serviceHours` / `.contact` columns. Photo bytes live in the row on
the same reasoning as officer and facility photos above, and admins manage the
list (add, replace, reorder, activate, delete) in Pengaturan E-UKS. There is no
maximum count — the school decides how many slides it wants.

Ordering is an explicit `sortOrder` integer, not creation order, so reordering
never depends on when a photo was uploaded. Reorder swaps the `sortOrder` of
two adjacent rows inside one transaction, which keeps the list consistent even
if two admins move photos at the same time. `isActive` lets a photo be taken
out of rotation without deleting it.

Hero photos are sized to 1920 px (`EUKS_HERO_MAX_EDGE`) rather than the 1280 px
used for cards, because a hero fills the viewport width where a card does not.

| Endpoint | Method | Access |
|---|---|---|
| `/api/e-uks/hero-images` | `POST` create, `PATCH` update/reorder, `DELETE` remove | ADMIN |
| `/api/e-uks/hero-images/[imageId]/photo` | `GET` serve, `PUT` upload/replace | GET `euks.view`; writes ADMIN |
| `/api/e-uks/hero-logos` | `POST` create, `PATCH` update/reorder, `DELETE` remove | ADMIN |
| `/api/e-uks/hero-logos/[logoId]/logo` | `GET` serve, `PUT` upload/replace, `DELETE` clear file | GET `euks.view`; writes ADMIN |

### Hero logos

`EuksHeroLogo` (migration `20260912120000_add_euks_hero_logos`) holds the
institution logos overlaid on the top-left of the hero. It is a separate table
from `EuksHeroImage` despite the similar shape: a logo is a static layer drawn
`object-contain` at a fixed height and may be an SVG, whereas a hero image is a
16:9 background cropped `cover` and never an SVG. Merging them would force a
"kind" column plus branching in every query and every component.

Logos accept JPG, PNG, SVG, and WebP; the size limit is the `euks.hero.logo` upload slot, 512 KB by default and admin-configurable. `name` is required and
becomes the `alt` text, because a logo represents an institution and must not
degrade into an unlabelled image for screen-reader users.

SVG support is the reason `lib/euks-logo.ts` exists rather than reusing
`detectProfilePhotoType`. SVG has no magic bytes, so the detector skips the BOM,
XML declaration, comments, and DOCTYPE and then requires the first real element
to be `<svg` — searching for `<svg` anywhere would accept an HTML file with an
inline `<svg>`. Uploads that parse as SVG are additionally rejected when they
carry `<script>`, `<foreignObject>`, event handlers, `javascript:` URLs, remote
`<use>`, or entity definitions. Serving is defence in depth: logos are only ever
rendered through `<img src>` (which already blocks scripts and remote loads),
and the GET route adds `nosniff`, a `sandbox` CSP, and
`Cross-Origin-Resource-Policy: same-origin` so a logo opened directly in a tab
cannot inherit the app origin.

Logo files bypass `EuksPhotoField`, which resizes uploads through a canvas —
that would rasterise an SVG and destroy exactly what makes it worth uploading.

In the hero the logo row sits in the flex flow with `mb-auto` rather than being
absolutely positioned, so it cannot overlap the title when many logos wrap on a
narrow screen. `EuksHeroLogos` is wrapped in `memo`: the hero re-renders on
every slide change and the logos do not depend on the slide, so memoising keeps
the same DOM nodes alive and the logos genuinely never blink. Logos are drawn
directly on the carousel photo with no plate, border, padding, or blur behind
them; legibility relies on the hero's own dark overlay. Max width is set
to four times the height at each breakpoint (48/56/64 px → 192/224/256 px) so
that any logo up to a 4:1 ratio displays at full height, keeping the row
visually even.

The carousel is roughly sixty lines of component code with no new dependency.
What the page needs is a background crossfade, not a scrollable track: Embla,
Swiper, and Keen all ship a drag/snap engine whose behaviour would then have to
be switched off, and Embla's own fade plugin describes itself as eliminating
the concept of scrolling. Paying ~9.7 KB gzip to disable the feature being
imported is the wrong trade.

The title block is a sibling of the slide stack, not a child, so it is
structurally incapable of moving when a slide changes — the requirement is
enforced by the DOM shape rather than by CSS that a later edit could undo.

Autoplay runs at 6.5 s, pauses on hover and focus, and stops permanently once
the reader touches any control, following the APG carousel pattern; the pause
button is first in tab order and `prefers-reduced-motion` disables autoplay
entirely. A live region announces the current slide.

With no photos uploaded, the hero renders a leaf-green gradient with a dot
pattern instead of collapsing, so the page is presentable before the school has
supplied any imagery. The same applies per-section: officers fall back to
initials on a deterministic gradient, facilities to a mapped icon.

The `--euks-*` tokens in `app/globals.css` scope the leaf-green accent to this
module. The app's own primary colour is unchanged; E-UKS reads as a health unit
inside SISMEPDA rather than as a differently-themed app.

### Trend grouping is textual, not clinical

`EuksVisit.complaint` and `.treatment` are free text. `lib/euks-trends.ts`
groups them by normalised text (trimmed, case-folded) and labels each group
with the spelling operators used most often. It deliberately does no stemming,
synonym mapping, or medical grouping: deciding that "ISPA" and "batuk pilek"
are the same condition is a clinical judgement this app has no authority to
make, and a wrong mapping would silently distort every statistic on the page.
The page states this limitation to the reader. If the school later wants
consolidated categories, the correct fix is a curated complaint list on the
input form, not fuzzy matching after the fact.

One departure from wireframe 03, forced by the free-text schema:

- The monthly chart plots total visits per month, not columns stacked by
  treatment type — stacking needs a fixed set of categories that does not exist.

Wireframe 02's identity content (profile, pengurus, fasilitas, hero photos) is
configuration managed in Pengaturan; the home page renders whatever is active
there.

Empty months inside the range are kept at zero rather than skipped, so a quiet
month reads as quiet instead of vanishing from the axis.

### Ringkasan Kunjungan visual grammar

The visit summary deliberately uses a *different shape per kind of question*,
because four blocks drawn as the same blue bar read as one repeated block and
the reader stops distinguishing them. Every number still comes from
`monthlyVisitCounts()` / `monthlyVisitStats()` / `rankTerms()` — the redesign
changed drawing only, not aggregation.

| Block | Shape | Question it answers |
|---|---|---|
| KPI band | three segments in one surface, small lucide icon each | how large |
| Tren Kunjungan UKS | line + soft area, full width | movement over time |
| Keluhan Terbanyak | ranked bars with `#n`, count and share | complaint ranking |
| Komposisi Tindakan | legend + 100-square waffle grid | treatment share of the whole |

#### Complaint → treatment drill-down

The two ranking cards share one piece of state, `selectedComplaint`, which
defaults to **Semua Keluhan** (global ranking — the pre-existing behaviour).
Clicking a complaint row and choosing from the `Saring menurut keluhan` select
in the treatment card header are two views of that single value, so the
highlighted row and the select can never disagree. Clicking the already-selected
row clears back to Semua Keluhan.

Filtering matches on the **normalised complaint key**, the same one
`rankTerms()` groups by — never a raw substring. `Pusing berat` is therefore a
different group from `Pusing`, exactly as it is in the ranking above it.
Membership is tested per group rather than exclusively, so a visit recording
several complaints would land in each relevant group; today's schema stores one
complaint term per visit (verified against the data: zero rows contain a
separator), which is why no splitting is applied.

`Lainnya` *is* selectable, because its members are mappable: `termGroupMembers()`
derives them from the same tally and ordering as the ranking, so the row means
"every complaint outside the top N", not a complaint literally spelled
"Lainnya". The subtitle says so in words rather than echoing the label.

Percentages are re-computed inside the subset: `rankTerms()` divides by all
non-empty treatment entries on the *selected* visits, so a filtered panel
answers "of the treatments given for this complaint" just as the global panel
answers it for all visits. Global counts are untouched — selecting a complaint
never mutates the global ranking.

`treatmentRankingByComplaint()` pre-aggregates every group on the server in one
pass over the already-fetched visits: no extra query, no per-complaint request,
and no raw `EuksVisit` rows shipped to the browser. Switching complaints is a
dataset swap, so it is instant and never navigates. The state stays local rather
than in the URL — this is a glance-level drill-down on a profile page, and the
home page has no canonical query-param state to join.

A complaint whose visits record no treatment shows an explicit empty state
("Belum ada data tindakan pada pilihan ini.") with the filter still usable, not
an empty grid or a `NaN%`. Rows are real `<button>`s with `aria-pressed`, and
selection is marked by a check icon, bolder label, tinted background and an
accent edge — never by colour alone.

#### Komposisi Tindakan

The treatment card answers "how large is each share", not "which is largest",
so it is drawn as a waffle: legend first, then a CSS-grid block of squares,
then the note *Komposisi dihitung berdasarkan tindakan yang dicatat pada setiap
kunjungan.* The earlier lollipop was replaced because a dot's position along a
track reads as a level or a score, which treatment terms do not have. Layout is
strictly vertical — title and filter, legend, waffle, note — because the card
sits in a two-column grid and has no horizontal room for a side-by-side legend.

The legend shows at most the **three** largest treatments; everything else is
merged into one neutral **Tindakan lainnya** row carrying a `Gabungan N
tindakan lain` subtitle. The merge is presentation only: `rankTerms()` output is
untouched, and the slice counts still sum to the original total. Colour runs
primary green → soft green → warm amber → neutral, with the greens taken from
the `--euks-accent` tokens so both themes follow automatically.

**Box allocation uses largest-remainder, and that is the point of the helper.**
At most 100 squares are drawn so the card cannot grow taller as visits
accumulate. Up to 100 entries one square is one visit; above that each square is
about 1% and the note says so. Rounding each category independently would yield
99 or 101 squares and a legend that contradicts the picture, so
`allocateBoxes()` floors every share and hands the remaining squares to the
largest fractional parts, breaking ties by index — deterministic, and exactly
100 every time. `tests/euks-treatment-composition.test.ts` asserts the sum over
adversarial splits (thirds, sevenths, 999999/1).

Only the **first square of each category** is a tab stop; the rest are
`tabindex="-1"` and `aria-hidden`, because 100 sequential stops would trap
keyboard users inside one graphic while telling them nothing the first square
does not. Legend rows are buttons that pin a highlight (working on touch, which
has no hover), hover and focus raise it transiently, and a polite live region
names the highlighted category in words so the reading never depends on colour
alone.

`monthlyVisitStats()` adds distinct visitors per month on top of the existing
month series; its `count` values are asserted equal to `monthlyVisitCounts()`
so a redesign can never silently move a number. Visits whose `studentId` is not
selected report `students: 0` rather than inventing a count.

The trend chart carries one thin dashed average reference line, one `Tertinggi`
marker, and nothing else — annotation past that competes with the data. The
final month is flagged `Sep*` when `isPartialFinalMonth()` says the last
recorded visit date is before the month's end, so a month still in progress is
not read as a collapse. One deterministic sentence sits under the chart (peak
month, plus the partial-month caveat); no causal claim is made, because nothing
in the data supports one.

Colour stays inside one accent family (`--euks-accent`) with hierarchy carried
by opacity and weight, never by hue per category, and every value is also
present as text or an SVG `<title>` so no information depends on colour. Point
hit areas are transparent 14px circles with `tabIndex`, so tooltips are
reachable by tap and keyboard, not hover only. The tooltip itself is the shared
card (see [Chart tooltips](#chart-tooltips)); it repeats the month, the visit
count, the distinct-visitor count, and — on the final month only — the
partial-month caveat, so the asterisk in the axis label is never the only place
that context exists. Hover also widens the nearest-x hit column, which is why a
month is selectable anywhere in its vertical strip.

### Why there is no weight-for-age chart

Wireframe 06 shows two charts, hand-labelled "Tinggi Badan" and "Berat Badan".
Only the height one is built. WHO states plainly that weight-for-age reference
data **are not published beyond age 10**, because the indicator cannot separate
height from body mass during the pubertal growth spurt — a tall 14-year-old
would read as overweight. SISMEPDA's students are VII-IX (roughly 12-15), so
every one of them falls in that excluded range.

Weight is not lost: it is recorded in the measurement table and drives the
BMI-for-age chart and the nutrition category, which is the indicator WHO and
Permenkes both intend for this age group.

`toHeightSeries()` drops measurements it cannot place — no birth date, or an
age outside the 5-19 year table — rather than clamping them to the edge of the
reference, which would put the student in the wrong band. The chart renders an
explicit message for each case: missing sex, no plottable measurement, or an
age outside the reference range.

## API

`POST /api/e-uks/measurements` records one measurement (409 when that student already has one on that date); `DELETE /api/e-uks/measurements/[measurementId]` removes one. Both require `euks.edit` and write an `AuditLog` entry in the same transaction.

`POST /api/e-uks/visits` creates a visit; `PATCH`/`DELETE /api/e-uks/visits/[visitId]` edit and remove one. All three require `euks.edit`, validate with zod, reject inactive students, and append an `AuditLog` entry (`EUKS_VISIT_CREATED`/`UPDATED`/`DELETED`) inside the same transaction as the change. Clients refresh via `router.refresh()` rather than optimistic updates.

`POST` also accepts `notify: true` ("Simpan & Kirim Notifikasi"). The notification runs *after* the transaction commits and requires `euks.visits.notify` on top of `euks.visits.create`: a WhatsApp call to an external worker must never be able to roll back a valid visit, and the response carries `notification` separately so the client can report a saved visit and a failed message as the two distinct facts they are.

`POST /api/e-uks/visits/[visitId]/notify` sends or re-sends the notification for an existing visit. It requires `euks.visits.notify` and returns `{ status, message, recipientName, recipientPhone }`. It is a separate endpoint rather than a flag on `PATCH` because sending is not editing — it has its own permission, its own irreversible effect, and may be performed by someone who may not change the visit's contents.

`/api/e-uks/officers` and `/api/e-uks/facilities` each expose `POST` (create), `PATCH` (edit fields, toggle `active`, or `move` one position) and `DELETE` (remove the row), all ADMIN-only and each writing an `AuditLog` entry (`EUKS_OFFICER_*`/`EUKS_FACILITY_*`, including `_PHOTO_UPDATED`) in the same transaction. The photo sub-routes are described under Settings photos.

`/api/e-uks/hero-images` exposes `POST` (create), `PATCH` (edit caption, toggle `active`, or `move` one position) and `DELETE`, all ADMIN-only, each writing an `EUKS_HERO_IMAGE_*` `AuditLog` entry in the same transaction. `PUT /api/e-uks/hero-images/[imageId]/photo` uploads or replaces the image; `GET` serves it to any `euks.view` reader. See Home page composition.

`/api/e-uks/hero-logos` mirrors that shape for the hero logo overlay: `POST`, `PATCH` (rename, toggle `active`, or `move` one position) and `DELETE`, ADMIN-only, each writing an `EUKS_HERO_LOGO_*` `AuditLog` entry in the same transaction. `PUT /api/e-uks/hero-logos/[logoId]/logo` uploads or replaces the file (JPG/PNG/SVG/WebP, size per the `euks.hero.logo` slot), `DELETE` clears it while keeping the row, and `GET` serves it to any `euks.view` reader. See Hero logos for the SVG validation rules.

## Portal E-UKS

### SIPINTAR

SIPINTAR uses `sipintar.smpn2blitar.sch.id`; the legacy `uks.smpn2blitar.sch.id`
redirects permanently while preserving the path and query string. Both exact
HTTPS origins remain accepted by portal CORS and write checks so already-open
legacy clients continue working. Login destinations for either portal root
are normalized to the SIPINTAR origin. Other origins remain denied.
`GET /api/e-uks/portal/me` resolves current database RBAC into UI capabilities
and reads the active student linked to the authenticated account. It accepts no
query parameters. Counseling reply capability still requires both membership
in `tim_konseling` and its explicit manage permission.

`GET /api/e-uks/portal/student?section=card|visits|measurements` accepts no student
identifier and rejects extra/duplicate query parameters. It binds reads to the
active account's linked active student on every request. Visits and measurements
are limited to the latest 50 records. Card rendering uses an existing, unrevoked
SP3 credential only when its derived hash matches the stored short token hash;
it never issues, rotates, or modifies credentials. All responses remain private,
no-store, and use the existing portal CORS policy. No new schema or migration.

`tests/sipintar-http.integration.test.ts` exercises these HTTP boundaries on the
guarded local development database; normal test runs skip this DB integration.

The public portal at `sipintar.smpn2blitar.sch.id` reads the nutrition snapshot
through `/api/e-uks/portal/nutrition`. The API requires
`euks.measurements.read` and returns the five category counts for the school
and each grade. The portal camera uses `/api/e-uks/portal/scan` to create a UKS draft,
save a visit, or cancel a draft. It requires both `scan.uks.use` and
`euks.visits.create` and reuses the existing Sismepda scan transactions.
The portal records visits without sending WhatsApp notifications.

SIPINTAR `/kiosk` uses the same portal scan endpoint for a 1366 × 768 USB
scanner workstation. `action=scan` accepts optional `source=USB|CAMERA`;
omission retains the legacy CAMERA source. Source MANUAL remains exclusive to
the explicit select command. Options also return `serverNow`; scan/save results
return the original server `scannedAt` plus the student's NIS for identity
checking. These are additive response fields, without a schema migration.
The scanner creates only a draft: complaint, treatment and follow-up still
require explicit operator confirmation before save. A confirmed SAVED response
immediately releases the kiosk for the next student; no countdown or automatic
health-record creation. Save/cancel/replay keep the existing event ownership,
fingerprint, current RBAC and exact portal origin checks.

The counseling portal uses the Sismepda session and stores messages in
`CounselingMessage`. An active student account can read and write only the
thread belonging to its linked active student. The `tim_konseling` role with
`euks.counseling.manage` can read and reply to existing student threads.
The role is created without members. School administrators assign it through
Pengaturan Akses. The portal sends no message text to external services.

The APIs allow credentialed browser access from the E-UKS origin only.
Counseling writes verify that origin, limit messages to 500 characters, and
use a per-author request ID to make retries idempotent. Responses are private
and uncached. Messages are included in the normal Sismepda database backups.

## Profil publik SIPINTAR — 8 Desember 2026

Beranda SIPINTAR memakai `GET /api/e-uks/portal/showcase` untuk konten pengenalan
UKS dari pengaturan yang sama. Respons hanya memilih nama/deskripsi/lokasi/jam
profil unit, hero aktif berfoto, pengurus aktif (nama tampil, kategori, jabatan,
framing/foto), dan fasilitas aktif. Tidak membaca siswa, akun, kartu, kesehatan,
atau percakapan. Konten editorial aktif ini dipublikasikan ke pengunjung SIPINTAR
sesuai permintaan pengelola; pengaturan dan endpoint lama tetap berizin seperti
sebelumnya. Tidak ada migrasi atau salinan data.

Foto dilayani lewat `/api/e-uks/portal/showcase/{hero|officer|facility}/{id}/photo`.
Setiap request memeriksa entri masih aktif dan berfoto; kunci storage tidak
diterima dari klien dan tidak dikirim dalam JSON. Resolver media storage/legacy
yang sama dipakai ulang. MIME dibatasi JPEG/PNG/WebP. Metadata dan foto
`private, no-store`; CORS memakai allowlist origin portal lama/SIPINTAR.
Hanya GET/HEAD/OPTIONS didaftarkan publik di route-policy. API autentikasi,
profil lama, pengelolaan foto, kartu dan riwayat tidak berubah izinnya.

Tes HTTP lokal `tests/euks-showcase-http.integration.test.ts` memeriksa publikasi
aktif, perubahan langsung, pencabutan foto setelah nonaktif, framing, pembatasan
field, CORS, dan endpoint kesehatan tetap 401. Jalankan setelah build melalui
`npx tsx scripts/with-db.ts local -- npx tsx --test tests/euks-showcase-http.integration.test.ts`.

### Ringkasan SIPINTAR (8 Desember 2026)

Portal SIPINTAR kini memakai capability `summary` (measurements.read atau overview.read) serta capability `overview` tersendiri. Endpoint `/api/e-uks/portal/overview` menegakkan `euks.overview.read` sebelum query, menerima pasangan from/to SchoolDate inklusif atau seluruh rentang historis, dan mengembalikan statistik kunjungan, siswa unik, tren bulanan, peringkat keluhan/tindakan serta hubungan keduanya. Fungsi agregasi sama dengan beranda E-UKS; tidak mengirim studentId atau baris individu.

Endpoint portal nutrition tetap kompatibel dengan kontrak lama, dengan tambahan summary sekolah/per tingkat dari summarizeNutrition: siswa aktif, cakupan, belum terklasifikasi beserta alasan, tanggal terakhir dan sebaran kelas. Izin tetap euks.measurements.read, terpisah dari ringkasan kunjungan. Tidak ada perubahan schema, seed atau notifikasi. Kedua endpoint memakai cookie, CORS portal dan private/no-store. Tes unit sipintar-summary dan tes HTTP lokal sipintar-summary-http.integration mencakup rentang, agregat dan pemisahan/pencabutan izin.

### Workspace native pada domain SIPINTAR

Seluruh registry navigasi grup e-uks dipakai bersama oleh SISMEPDA dan pusat `/kelola` SIPINTAR. Admin Sistem dengan grant efektif memperoleh semua modul. Halaman yang sama dapat dirender di origin SIPINTAR melalui proxy khusus subtree UKS dengan header display X-Sipintar-Workspace, yang hanya memilih branding/layout dan tidak pernah memberi izin. Native pages/API tetap memakai guard dan service yang sama.

Sesi host-only portal ditransfer lewat proof JWE purpose khusus dan TTL 45 detik pada body POST, bukan URL. Endpoint workspace mengotorisasi akun/tujuan, membatasi ukuran body, memvalidasi target internal dan signature/expiry, lalu membuat cookie identitas Auth.js host-only. Grant tidak masuk proof. Akun aktif diperiksa saat exchange dan grant database diperiksa setiap halaman/API. Logout menghapus sesi host SIPINTAR dan sesi asal; workspace endpoint melewati proxy wrapper Auth.js karena refresh cookie pada DELETE akan membatalkan logout. Endpoint write UKS untuk dokumen/kebugaran/menstruasi menambahkan origin SIPINTAR secara eksplisit; daftar origin tepercaya administrasi umum tetap sama. Tidak ada migrasi, seed, atau database tandingan.

Pengujian: unit menu dibandingkan registry asli, HTTP lokal memakai role system_admin dengan fixture fiktif untuk membuka seluruh modul dan CRUD kunjungan, serta browser opsional melalui helper SIPINTAR untuk form pengukuran nyata, layout dan navigasi. Role dicabut sebelum permintaan terakhir untuk membuktikan bahwa proof bukan otorisasi yang membeku.
