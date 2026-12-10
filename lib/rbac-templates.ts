/**
 * Template role bawaan.
 *
 * CLIENT-SAFE: tidak mengimpor Prisma.
 *
 * Template hanya dipakai sebagai NILAI AWAL saat sebuah role belum ada. Seed
 * tidak pernah menimpa isi role yang sudah ada, karena admin boleh menyesuaikan
 * permission lewat UI dan penyesuaian itu tidak boleh dikembalikan diam-diam
 * setiap kali deploy berjalan. Template BUKAN otoritas permanen.
 *
 * Tidak ada implikasi otomatis di sini: setiap key ditulis lengkap, termasuk
 * pasangan read-nya. Aturan legacy semacam "boleh edit berarti boleh lihat"
 * direproduksi sebagai daftar eksplisit, bukan sebagai aturan evaluator.
 *
 * Granularitas key mengikuti guard yang benar-benar ada di kode (lihat
 * lib/rbac-permissions.ts): satu key `*.write` menutup create/update/delete
 * bila ketiganya dijaga guard yang sama di HEAD. Pemisahan lebih halus
 * membutuhkan guard baru, bukan sekadar key baru.
 */

import { SYSTEM_ADMIN_ROLE_KEY } from "@/lib/rbac-permissions"

export type RoleTemplate = {
  readonly key: string
  readonly name: string
  readonly description: string
  readonly isSystem: boolean
  readonly isProtected: boolean
  /**
   * Permission awal role ini. Kosong untuk `system_admin` karena kewenangannya
   * berasal dari bypass terkontrol berbasis key, bukan dari baris
   * RolePermission — menyalin role ini tidak menyalin bypass-nya.
   */
  readonly permissionKeys: readonly string[]
}

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  { key: "pembina_ekstra", name: "Pembina Ekstrakurikuler", description: "Mencatat kegiatan ekstra binaan sesuai penugasan", isSystem: true, isProtected: false, permissionKeys: ["kesiswaan.read.own", "kesiswaan.write.own", "kesiswaan.export.own"] },
  { key: "waka_kesiswaan", name: "Waka Kesiswaan", description: "Mengelola program, pembinaan dan laporan kesiswaan", isSystem: true, isProtected: false, permissionKeys: ["kesiswaan.read.all", "kesiswaan.write.all", "kesiswaan.manage", "kesiswaan.verify", "kesiswaan.export.all"] },
  {
    key: SYSTEM_ADMIN_ROLE_KEY,
    name: "Admin Sistem",
    description:
      "Akses penuh terkendali. Tidak dapat dihapus; kewenangannya melekat pada key role, bukan pada daftar permission.",
    isSystem: true,
    isProtected: true,
    permissionKeys: [],
  },
  {
    key: "guru",
    name: "Guru",
    description:
      "Mengelola absensi, profil, dan pelanggaran siswa pada kelas binaannya. Dapat membaca dokumen UKS yang dibagikan. Pengelolaan modul khusus memerlukan izin tambahan.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "attendance.dashboard.read.assigned_classes",
      "attendance.reports.read.assigned_classes",
      "attendance.read.assigned_classes",
      "attendance.write.assigned_classes",
      "attendance.export.assigned_classes",
      "students.profile.read.assigned_classes",
      "students.accounts.manage.assigned_classes",
      "students.violations.read.assigned_classes",
      "students.violations.create.assigned_classes",
      "teachers.directory.read",
      "euks.shared_documents.read",
      "workbook.links.read.own",
      "workbook.links.update.own",
      // Jadwal: hanya kemampuan MELIHAT. Jadwal guru lain, pengelolaan,
      // impor, dan Waktu & Kegiatan tetap harus diberikan secara sengaja.
      "schedule.own.read",
      "schedule.classes.read",
      "schedule.free_teachers.read",
    ],
  },
  {
    key: "pengawas",
    name: "Pengawas",
    description:
      "Memantau dashboard dan laporan absensi seluruh kelas serta membaca supervisi buku kerja. Tanpa kewenangan menulis, menilai, atau mengekspor.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "attendance.dashboard.read.all",
      "attendance.reports.read.all",
      "teachers.directory.read",
      "workbook.supervision.read",
    ],
  },
  {
    key: "kepala_sekolah",
    name: "Kepala Sekolah",
    description:
      "Pemantauan Pengawas ditambah ringkasan BOS dan data Sarpras. Data kesehatan per siswa tidak otomatis; bukan bypass admin.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "attendance.dashboard.read.all",
      "attendance.reports.read.all",
      "teachers.directory.read",
      "workbook.supervision.read",
      "bos.read",
      "sarpras.read",
    ],
  },
  {
    key: "pengurus_uks",
    name: "Pengurus UKS",
    description:
      "Mencatat kunjungan, pengukuran, tindak lanjut absensi sakit, dan mengelola E-Magazine SIPINTAR. Pengaturan profil/pengurus/fasilitas UKS bukan bawaan.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "euks.content.read",
      "euks.documents.read",
      "euks.documents.manage",
      "euks.magazines.manage",
      "euks.overview.read",
      "euks.visits.read",
      "euks.visits.create",
      "euks.visits.update",
      "euks.visits.delete",
      "euks.monitoring.read",
      "euks.measurements.read",
      "euks.measurements.create",
      "euks.measurements.delete",
      "euks.sick_absences.read",
      "euks.sick_absences.update",
      "euks.complaint_options.read",
    ],
  },
  {
    key: "pengurus_bos",
    name: "Pengurus BOS",
    description:
      "Mencatat dan memperbaiki realisasi BOS serta menambah kategori. Anggaran, pengelolaan kategori, dan akses BOS bukan bawaan.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "bos.read",
      "bos.entries.create",
      "bos.entries.update",
      "bos.categories.create",
    ],
  },
  {
    key: "pengurus_sarpras",
    name: "Pengurus Sarpras",
    description:
      "Mengelola lokasi, jenis, barang, dan foto sarana prasarana.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "sarpras.read",
      "sarpras.history.read",
      "sarpras.photos.read",
      "sarpras.locations.create",
      "sarpras.locations.update",
      "sarpras.locations.delete",
      "sarpras.item_types.create",
      "sarpras.item_types.update",
      "sarpras.item_types.delete",
      "sarpras.items.create",
      "sarpras.items.update",
      "sarpras.items.delete",
      "sarpras.photos.create",
      "sarpras.photos.delete",
    ],
  },
  {
    key: "siswa",
    name: "Siswa",
    description:
      "Kartu menstruasi pribadi melalui tautan akun ke siswa; tidak membuka data siswa lain maupun pantauan umum.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [
      "euks.menstruation.read.own",
      "euks.menstruation.create.own",
      "euks.menstruation.update.own",
    ],
  },
  {
    key: "wali_murid",
    name: "Wali Murid",
    description:
      "Akses anak terhubung melalui relasi wali per akun; tanpa permission umum sekolah atau konseling.",
    isSystem: true,
    isProtected: false,
    permissionKeys: [],
  },
]

export function getRoleTemplate(key: string): RoleTemplate | undefined {
  return ROLE_TEMPLATES.find((template) => template.key === key)
}
