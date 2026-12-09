# Students

ADMIN manages students at `/siswa` and imports/adds them at `/siswa/input`; legacy `/siswa/kelola` redirects to the canonical combined page. Students require a name, class, and at least one NIS or NISN. NIS and NISN are independently unique, editable and nullable. CSV/manual imports validate identifiers/classes; active status controls roster participation.

Birth date and sex (`birthDate`, `gender`) are optional demographic fields consumed by [E-UKS](e-uks.md) for BMI-for-age. They can be filled in three places: the manual form at `/siswa/input`, the CSV import, and the edit dialog at `/siswa`. Both are nullable so the roster stays usable while they are filled in gradually — an empty value never blocks a save, and an empty CSV cell never overwrites an existing value. CSV accepts the optional trailing columns `tanggal_lahir` and `jenis_kelamin`, located by header name so files written before these columns existed still import unchanged. `tanggal_lahir` accepts `YYYY-MM-DD`, `DD/MM/YYYY`, or `DD-MM-YYYY`; `jenis_kelamin` accepts `L`/`P` or `Laki-laki`/`Perempuan`. A row whose value is present but unparseable is flagged (`tanggal_lahir_tidak_valid`, `jenis_kelamin_tidak_valid`) rather than silently imported blank.

`CsvDelimiterField` (shared by student import, teacher import, and
`/export-data`) offers comma, semicolon, tab, pipe, or a typed character.
Two constraints hold it together: the tab option's value must come from a
TypeScript string expression, because a JSX attribute like `value="\t"` yields
backslash-plus-t — a two-character delimiter that fails `isValidCsvDelimiter()`
and makes the parser throw. And the trigger must map the selected value to a
label, since Base UI's `SelectValue` otherwise renders the raw delimiter
character. `tests/csv-delimiter-field.test.ts` asserts both.

Permanent deletion requires a matching confirmation identifier. The handler removes related attendance rows and violation points before deleting the student; this is destructive and changes historical aggregates. Deactivation is the non-destructive alternative. A linked personal account or any menstrual record/history/conflict blocks permanent deletion with HTTP 409 before any attendance is removed; sensitive history is not erased automatically.

`/siswa/[studentId]` is the canonical authenticated profile. It is resolved through class scope, so an inaccessible student appears not found. The profile shows current identity/class/status, attendance counts and percentage over recorded rows, monthly trend, current consecutive-HADIR streak, latest ALFA, current-month absence count, and paginated/filterable history. Dates/status are validated and pages clamped. The displayed class for historic attendance is the student's **current class**; the schema has no enrollment or class-history snapshot.

Authenticated users can add violation points only for a student in their accessible class. Entries record category, positive points, optional note, occurrence date and recording user. Severity/progress is derived from cumulative points; deletion/editing is not exposed by the current endpoint.

## Kartu QR siswa

`/scan` → **Kartu QR** issues printable cards per class with
`scan.cards.manage` plus `students.master.read`. Select students and choose
**Cetak kartu pelajar** to print all selected students, automatically issuing only
missing credentials. Existing active credentials are retained, including cards
issued before this feature. **Terbitkan QR yang belum ada** still skips existing
cards; **Ganti QR terpilih** requires explicit confirmation and revokes old cards.

New cards and reprints use `SP3:` plus a 25-character uppercase alphanumeric
token derived from a credential-specific value with a 128-bit HMAC output.
The QR contains no student identifier. Its SHA-256 hash is stored in
`StudentQrCredential.shortTokenHash`. A partial unique index permits one active
credential per student. Rotation is serialized, checks the expected current
credential, and revokes all QR formats linked to that row. It writes an audit
event without token material. Moving
class or correcting a number does not require reissuing the QR. Deactivation
prevents new scans. A static QR can be copied: scanning is an authenticated,
supervised operator activity and displays name, class and identifier for checking;
it is not student self-attendance or identity proof on its own.

Legacy `SP1:` originals and signed `SP2:` cards still scan against the same row.
The first compact reprint adds the short hash to that row. Reprinting requires
the same `AUTH_SECRET` (fallback `NEXTAUTH_SECRET`) that generated the short code.
If the secret changes, registered `SP3:` prints still scan, but reprinting an
existing short code requires the original key or explicit card replacement.
Legacy `SP2:` signatures require the original signing key. Printing requires the
same two permissions and origin check as issuing. Reprint-only requests do not
create issuance audit entries; mixed requests audit only new credentials.

Cards measure 90 × 55 mm and follow the navy/blue school design, using the app
logo, school name, student name, NIPD / NIS and class. The header title and school
name share a centered separator; identity rules are thin light blue. A vector
Code 128 barcode below the QR encodes the existing NIS string exactly, including
five-digit identifiers and leading zeroes; the same digits appear below the bars.
It is generated locally using `bwip-js` (Code 128 encoder), with a ten-module white quiet
zone on both sides, without an external barcode service. Missing or non-numeric
NIS displays an unavailable message instead of inventing a value or substituting
NISN. The barcode is an identifier for compatible external services; `/scan`
attendance/UKS requires a QR credential. The compact QR uses version 2 with
error correction M and a four-module quiet zone within a 20 mm square.
Print settings offer A4 (default), A3, F4 (210 × 330 mm), custom
dimensions in mm, and portrait/landscape orientation. The preview paginates
complete cards with 5 mm cutting gaps and 8 mm page margins (8 cards on A4
portrait, 9 landscape). Print at 100% with browser headers/footers disabled and
matching printer paper. The school logo is embedded before printing. Scanner/
device/print testing remains necessary for each school's hardware.

## Akun pribadi siswa

Akun siswa aktif ditautkan unik melalui `User.studentId`; NIS berasal dari data induk dan dipakai persis sebagai teks, termasuk nol di depan. Login akun tertaut siswa hanya menerima NIS. Email opsional merupakan kontak, bukan alternatif login siswa; identitas email/NIP tetap melayani akun petugas yang tidak tertaut siswa. Siswa nonaktif dan akun nonaktif ditolak pada request berikutnya.

SELARAS menyediakan `/saya`, `/kartu-saya`, beranda dan akun pribadi. SIPINTAR menyediakan `/saya`, kartu/riwayat/pengukuran yang sudah ada, serta `/menstruasi`. Identitas berasal dari sesi aktif dan relasi siswa terkini, tidak pernah dari studentId/userId/classId yang dikirim browser. API pribadi menolak parameter asing dan ganda, membatasi halaman 50 baris, dan memakai private/no-store. Tidak ada penyimpanan data pribadi untuk akses offline.

Layanan baca pribadi mencakup identitas/NIS/NISN/kelas/wali kelas, status dan ringkasan absensi, jadwal revisi aktif untuk kelas saat ini, poin pelanggaran, kunjungan UKS, tinggi/berat, kebugaran, keanggotaan dan jadwal ekstra, presensi ekstra FINAL, serta prestasi VERIFIED yang mencantumkan siswa tersebut. Catatan internal pelanggaran, absensi, kebugaran, penilaian pembina, daftar peserta lain dan metadata petugas tidak ikut dikirim. QR hanya menampilkan credential aktif yang sudah diterbitkan; siswa tidak menerbitkan, mengganti atau memindai untuk mencatat kehadiran sendiri.

Konseling tetap memakai percakapan milik akun. Kartu menstruasi hanya untuk siswi aktif yang memenuhi syarat dan memiliki izin own; tambah/koreksi memakai transaksi, revision dan requestId existing. API portal pribadi hanya menerima episode/profil sendiri, tanpa studentId, batch mingguan atau aksi review. Ketiga izin yang disediakan role siswa adalah `euks.menstruation.read.own/create.own/update.own`. Pada akun tertaut siswa, role system_admin dibuang dari konteks otorisasi dan seluruh permission di luar tiga izin own tersebut ditutup, termasuk jika role petugas keliru ditambahkan. Menu bukan batas keamanan.

Administrator dengan `students.accounts.manage` dapat membuat akun baru melalui `/pengaturan/akun-siswa`; NIS wajib tersedia walaupun email kontak diisi. Pembuatan manual tetap memakai sandi 8–128 karakter. Operator SISMEPDA dapat menjalankan `scripts/provision-student-accounts.mjs` secara eksplisit untuk batch terotorisasi. Mode produksi memerlukan manifest SHA-256, jumlah siswa aktif yang diharapkan, database sismepda/public, flag operator dan backup terverifikasi. Dry run tidak menulis. Batch mencocokkan ulang id/NIS/tanggal lahir/tautan akun, menolak benturan login petugas, lalu menyiapkan role dan akun dalam satu transaksi SERIALIZABLE. Tidak ada seed, migrasi atau reset otomatis saat deployment.

Untuk mandat akun massal sekolah, sandi awal diturunkan dari tanggal lahir yang sudah diverifikasi dalam format DDMMYY (5 Juni 2013 menjadi 050613) dan disimpan sebagai bcrypt cost 12. Tidak ada sandi/hash di laporan atau audit. Perubahan sandi sendiri memerlukan sandi saat ini dan sandi baru minimal delapan karakter; hash yang sama dipakai SELARAS dan SIPINTAR, dengan sesi aplikasi masing-masing.

Implementasi: `lib/student-self.ts`, `lib/server-student-self.ts`, `lib/server-student-self-runtime.ts` (di bawah src pada SELARAS), `/api/student-self` pada SELARAS dan `/api/e-uks/portal/self` pada SISMEPDA untuk SIPINTAR. Schema database dan registry permission tidak berubah.

Relationships: attendance and reporting rules are canonical in [Attendance](attendance-reporting.md); scope is in [Authorization](../architecture/authentication-authorization.md). Primary files are `app/api/admin/students/route.ts`, `app/siswa/**`, `lib/student-input.ts` (pure parsing/validation, including demographics), `lib/server-student-profile.ts`, and `app/api/students/[studentId]/violation-points/route.ts`.
