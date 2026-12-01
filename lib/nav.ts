import { EUKS_DOCUMENT_READ_PERMISSIONS } from "@/lib/euks-documents"
import { SCHEDULE_PAGE_PERMISSIONS } from "@/lib/schedule-authorization"
import { WORSHIP_REPORT_PERMISSIONS } from "@/lib/worship-attendance"
import {
  LayoutDashboard,
  GraduationCap,
  ClipboardCheck,
  ClipboardList,
  UserCog,
  Contact,
  UserRoundCog,
  IdCard,
  Building2,
  BookOpen,
  Users,
  Database,
  Send,
  CircleUserRound,
  Settings,
  ShieldCheck,
  ScrollText,
  BotMessageSquare,
  FileDown,
  MessageCircleMore,
  Wallet,
  Boxes,
  HeartPulse,
  Home,
  Stethoscope,
  ClipboardPlus,
  SlidersHorizontal,
  CalendarClock,
  TerminalSquare,
  ScanLine,
  type LucideIcon,
} from "lucide-react"

export type NavItem = {
  type?: "item"
  title: string
  href: string
  icon: LucideIcon
  description: string
  /**
   * Permission yang membuat menu ini terlihat. Item tampil bila pemakai
   * memegang MINIMAL SATU key di sini.
   *
   * Menu bukan batas keamanan: daftar ini hanya mencerminkan guard server agar
   * pengguna tidak diarahkan ke halaman yang pasti menolaknya.
   */
  permissions?: readonly string[]
  requiresOwnMenstruation?: boolean
  /** Route matching strategy for the active state. Defaults to "prefix". */
  match?: "exact" | "prefix"
}

export type NavGroup = {
  type: "group"
  /** Stable id used to persist the open/closed state. */
  id: string
  title: string
  icon: LucideIcon
  children: NavItem[]
}

export type NavEntry = NavItem | NavGroup

export type NavViewer = {
  /** Grant efektif pemakai, hasil authorization context database terkini. */
  grants: ReadonlySet<string> | readonly string[]
  canReadOwnMenstruation?: boolean
}

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return entry.type === "group"
}

/** Nav filtering mirrors the server-side guards; it never grants access on its own. */
export function canSeeNavItem(item: NavItem, viewer: NavViewer): boolean {
  if (item.requiresOwnMenstruation && viewer.canReadOwnMenstruation !== true) return false
  // Tanpa daftar permission, item dianggap tersedia bagi setiap sesi yang sah
  // (mis. "Profil Saya"). Item yang dijaga WAJIB mencantumkan key-nya.
  if (!item.permissions || item.permissions.length === 0) return true

  const grants = viewer.grants instanceof Set ? viewer.grants : new Set(viewer.grants)
  return item.permissions.some((key) => grants.has(key))
}

/**
 * Filters the navigation tree for a viewer. Groups whose children are all
 * hidden are dropped entirely so no empty group is rendered.
 */
export function visibleNavEntries(entries: NavEntry[], viewer: NavViewer): NavEntry[] {
  const result: NavEntry[] = []
  for (const entry of entries) {
    if (isNavGroup(entry)) {
      const children = entry.children.filter((child) => canSeeNavItem(child, viewer))
      if (children.length > 0) result.push({ ...entry, children })
      continue
    }
    if (canSeeNavItem(entry, viewer)) result.push(entry)
  }
  return result
}

/** Flattens the tree into plain items (useful for lookups and tests). */
export function flattenNav(entries: NavEntry[]): NavItem[] {
  return entries.flatMap((entry) => (isNavGroup(entry) ? entry.children : [entry]))
}

function matches(item: NavItem, pathname: string): boolean {
  if (item.match === "exact" || item.href === "/") return pathname === item.href
  return pathname === item.href || pathname.startsWith(`${item.href}/`)
}

/**
 * Resolves the single active item for a pathname. When several items match
 * (e.g. "/guru" and "/guru/direktori"), the most specific href wins.
 */
export function activeNavHref(entries: NavEntry[], pathname: string): string | null {
  let best: string | null = null
  for (const item of flattenNav(entries)) {
    if (!matches(item, pathname)) continue
    if (best === null || item.href.length > best.length) best = item.href
  }
  return best
}

/** Group that owns `activeHref`, or null when the active item is top-level. */
export function activeNavGroupId(entries: NavEntry[], activeHref: string | null): string | null {
  if (!activeHref) return null
  for (const entry of entries) {
    if (!isNavGroup(entry)) continue
    if (entry.children.some((child) => child.href === activeHref)) return entry.id
  }
  return null
}

/**
 * Open/closed state for the collapsible groups.
 *
 * The active route only *seeds* the state: the first time a group becomes the
 * active one (initial render, refresh, or navigating in from elsewhere) it is
 * opened automatically so the current page is visible. From then on the entry
 * lives in the same map as every manual toggle, so the user can close an active
 * group again — the route never forces it back open.
 */
export function seedActiveGroup(
  state: Record<string, boolean>,
  previousActiveGroupId: string | null,
  activeGroupId: string | null,
): Record<string, boolean> {
  if (!activeGroupId) return state
  if (activeGroupId === previousActiveGroupId) return state
  if (state[activeGroupId] === true) return state
  return { ...state, [activeGroupId]: true }
}

export const dashboardItem: NavItem = {
  title: "Dashboard",
  href: "/",
  icon: LayoutDashboard,
  description: "Ringkasan absensi harian",
  permissions: ["attendance.dashboard.read.assigned_classes", "attendance.dashboard.read.all"],
  match: "exact",
}

export const mainNav: NavEntry[] = [
  dashboardItem,
  {
    title: "Scan Siswa",
    href: "/scan",
    icon: ScanLine,
    description: "Pindai kehadiran, ibadah Zuhur, dan kunjungan UKS",
    permissions: ["scan.attendance.use", "scan.uks.use", "scan.history.read", "scan.cards.manage"],
  },
  {
    title: "Kartu Menstruasi Saya",
    href: "/kartu-menstruasi",
    requiresOwnMenstruation: true,
    icon: HeartPulse,
    description: "Catatan pribadi; hanya data sendiri",
    permissions: ["euks.menstruation.read.own"],
  },
  {
    // Jadwal adalah rujukan harian, sehingga tetap menjadi menu utama.
    //
    // Satu menu untuk seluruh modul: "Jadwal Saya", "Jadwal Kelas", dan
    // seterusnya adalah TAB di dalam halaman ini, bukan item sidebar sendiri.
    title: "Jadwal",
    href: "/jadwal",
    icon: CalendarClock,
    description: "Jadwal pelajaran mingguan, jam kosong guru, dan struktur waktu",
    permissions: SCHEDULE_PAGE_PERMISSIONS,
  },
  {
    type: "group",
    id: "absensi",
    title: "Absensi",
    icon: ClipboardCheck,
    children: [
      {
        title: "Input Absensi",
        href: "/absensi/input",
        icon: ClipboardCheck,
        description: "Catat kehadiran siswa harian",
        permissions: ["attendance.read.assigned_classes", "attendance.read.all"],
      },
      {
        title: "Rekap Sekolah",
        href: "/rekap-sekolah",
        icon: Building2,
        description: "Statistik kehadiran seluruh sekolah",
        permissions: ["attendance.reports.read.assigned_classes", "attendance.reports.read.all"],
      },
      {
        title: "Rekap Kelas",
        href: "/rekap-kelas",
        icon: BookOpen,
        description: "Rincian absensi per kelas",
        permissions: ["attendance.reports.read.assigned_classes", "attendance.reports.read.all"],
      },
      {
        title: "Rekap Siswa",
        href: "/rekap-siswa",
        icon: Users,
        description: "Riwayat kehadiran per siswa",
        permissions: ["attendance.reports.read.assigned_classes", "attendance.reports.read.all"],
      },
    ],
  },
  {
    title: "Rekap Ibadah",
    href: "/rekap-ibadah",
    icon: ClipboardList,
    description: "Catat dan lihat keikutsertaan salat Zuhur per kelas",
    permissions: WORSHIP_REPORT_PERMISSIONS,
  },
  {
    type: "group",
    id: "data-master",
    title: "Data Master",
    icon: Database,
    children: [
      {
        title: "Siswa",
        href: "/siswa",
        icon: UserCog,
        description: "Kelola identitas, kelas, dan status siswa",
        permissions: ["students.master.read"],
      },
      {
        title: "Guru",
        href: "/guru",
        icon: Contact,
        description: "Kelola akun, profil, dan status guru",
        permissions: ["teachers.accounts.read"],
      },
      {
        title: "Wali Kelas",
        href: "/wali-kelas/input",
        icon: UserRoundCog,
        description: "Tentukan wali kelas tiap kelas",
        permissions: ["homerooms.read"],
      },
      {
        title: "Mata Pelajaran",
        href: "/mata-pelajaran",
        icon: BookOpen,
        description: "Kelola daftar mata pelajaran yang dipakai jadwal dan impor aSc",
        permissions: ["subjects.read"],
      },
    ],
  },
  {
    type: "group",
    id: "kesiswaan",
    title: "Kesiswaan",
    icon: GraduationCap,
    children: [
      { title: "Ringkasan", href: "/kesiswaan", icon: GraduationCap, description: "Partisipasi dan prestasi siswa", permissions: ["kesiswaan.read.all", "kesiswaan.read.own"], match: "exact" },
      { title: "Ekstrakurikuler", href: "/kesiswaan/ekstrakurikuler", icon: Users, description: "Program dan pembinaan ekstra", permissions: ["kesiswaan.read.all", "kesiswaan.read.own"] },
      { title: "Presensi Ekstra", href: "/kesiswaan/presensi", icon: ClipboardCheck, description: "Halaman kerja presensi per pertemuan", permissions: ["kesiswaan.read.all", "kesiswaan.read.own"] },
      { title: "Prestasi", href: "/kesiswaan/prestasi", icon: ScrollText, description: "Register dan timeline prestasi", permissions: ["kesiswaan.read.all", "kesiswaan.read.own"] },
      { title: "Monitoring & Evaluasi", href: "/kesiswaan/monitoring", icon: ClipboardList, description: "Rekap dan tindak lanjut kegiatan", permissions: ["kesiswaan.read.all", "kesiswaan.read.own"] },
    ],
  },
  {
    type: "group",
    id: "kurikulum",
    title: "Kurikulum",
    icon: BookOpen,
    children: [
      {
        title: "Direktori Guru",
        href: "/guru/direktori",
        icon: IdCard,
        description: "Profil lengkap, jadwal, dan data kepegawaian guru",
        permissions: ["teachers.directory.read"],
      },
      {
        title: "Supervisi Buku Kerja",
        href: "/supervisi-buku-kerja",
        icon: ClipboardList,
        description: "Pantau kelengkapan Buku Kerja seluruh guru",
        permissions: ["workbook.supervision.read"],
      },
    ],
  },
  {
    type: "group",
    id: "e-uks",
    title: "E-UKS",
    icon: HeartPulse,
    children: [
      {
        title: "Halaman Utama",
        href: "/e-uks",
        icon: Home,
        description: "Profil, pengurus, fasilitas, dan tren kesehatan UKS",
        permissions: ["euks.content.read", "euks.overview.read"],
        match: "exact",
      },
      {
        title: "Dokumen UKS",
        href: "/e-uks/dokumen",
        icon: FileDown,
        description: "Arsip SK, program kerja, anggaran, dan laporan UKS",
        permissions: EUKS_DOCUMENT_READ_PERMISSIONS,
      },
      {
        title: "Pantauan Kesehatan Kelas",
        href: "/e-uks/pantauan-kesehatan-kelas",
        icon: Stethoscope,
        description: "Ringkasan gizi, sakit, dan kunjungan UKS satu kelas",
        permissions: ["euks.monitoring.read"],
      },
      {
        title: "Pantauan Kesehatan Siswa",
        href: "/e-uks/pantauan-kesehatan",
        icon: Stethoscope,
        description: "Status gizi, riwayat sakit, dan pertumbuhan per siswa",
        permissions: ["euks.monitoring.read"],
      },
      {
        title: "Catatan Kebugaran",
        href: "/e-uks/kebugaran",
        icon: HeartPulse,
        description: "Hasil beep test dan riwayat daya tahan aerobik siswa",
        permissions: ["euks.fitness.read"],
      },
      {
        title: "Pencatatan Menstruasi Mingguan",
        href: "/e-uks/menstruasi-mingguan",
        icon: ClipboardCheck,
        description: "Konfirmasi mingguan dan peninjauan catatan pribadi",
        permissions: ["euks.menstruation.read"],
      },
      {
        title: "Riwayat Kunjungan UKS",
        href: "/e-uks/riwayat-kunjungan",
        icon: ClipboardPlus,
        description: "Catatan keluhan, tindakan, dan tindak lanjut kunjungan UKS",
        permissions: ["euks.visits.read"],
      },
      {
        // Statis dan tidak memuat data kesehatan siapa pun, jadi dikunci oleh
        // izin baca konten E-UKS yang sudah ada — bukan izin pantauan.
        title: "Panduan & Referensi",
        href: "/e-uks/panduan",
        icon: BookOpen,
        description: "Dasar perhitungan IMT/U, cara membaca hasil, dan tindak lanjutnya",
        permissions: ["euks.content.read"],
      },
      {
        title: "Pengaturan E-UKS",
        href: "/e-uks/pengaturan",
        icon: SlidersHorizontal,
        description: "Kelola identitas, carousel, pengurus, dan fasilitas UKS",
        permissions: [
          "euks.profile.update",
          "euks.officers.create", "euks.officers.update", "euks.officers.delete",
          "euks.facilities.create", "euks.facilities.update", "euks.facilities.delete",
          "euks.hero_images.create", "euks.hero_images.update", "euks.hero_images.delete",
          "euks.hero_logos.create", "euks.hero_logos.update", "euks.hero_logos.delete",
          "euks.complaint_options.create", "euks.complaint_options.update",
        ],
      },
    ],
  },
  {
    title: "BOS",
    href: "/bos",
    icon: Wallet,
    description: "Pengelolaan dan monitoring penggunaan dana BOS",
    permissions: ["bos.read"],
  },
  {
    title: "Sarpras",
    href: "/sarpras",
    icon: Boxes,
    description: "Inventaris dan kondisi sarana & prasarana sekolah",
    permissions: ["sarpras.read"],
  },
  {
    type: "group",
    id: "komunikasi-data",
    title: "Komunikasi & Data",
    icon: Send,
    children: [
      {
        title: "Laporan WhatsApp",
        href: "/laporan-whatsapp",
        icon: MessageCircleMore,
        description: "Salin laporan absensi untuk WhatsApp",
        permissions: ["reports.whatsapp.read.all"],
      },
      {
        // Tetangga langsung Laporan WhatsApp, dan sengaja di bawahnya: yang di
        // atas adalah laporan untuk disalin manual, yang ini adalah pengiriman
        // otomatis dari laporan yang sama.
        title: "WhatsApp Otomatis",
        href: "/whatsapp",
        icon: BotMessageSquare,
        description: "Status koneksi, jadwal, dan histori pengiriman otomatis",
        permissions: ["whatsapp.read"],
      },
      {
        title: "Export Data",
        href: "/export-data",
        icon: FileDown,
        description: "Download data dan rekap dalam CSV",
        permissions: ["students.master.export", "teachers.accounts.export", "homerooms.export", "school.holidays.export", "attendance.export.assigned_classes", "attendance.export.all"],
      },
    ],
  },
  administrationGroup(),
  {
    // Top-level, BUKAN anak Administrasi: isinya dokumentasi rekayasa
    // (perintah CLI), bukan administrasi sekolah. Satu halaman saja, jadi
    // tidak dibungkus grup yang bisa dibuka-tutup.
    title: "Development",
    href: "/development",
    icon: TerminalSquare,
    description: "Dokumentasi perintah CLI SISMEPDA",
    permissions: ["development.read"],
  },
]

/**
 * Administrasi adalah navigasi aplikasi, BUKAN menu akun.
 *
 * Pengaturan/Pengguna/Akses/Audit Akses adalah pekerjaan administratif atas
 * sekolah, bukan tindakan atas akun sendiri, sehingga tidak boleh bersembunyi
 * di balik popover profil. Sebagai `NavGroup` biasa di `mainNav`, kelompok ini
 * otomatis memperoleh penyaringan permission dan state buka/tutup yang sama
 * dengan kelompok lain — termasuk hilang total bila tidak ada satu pun anak
 * yang terlihat (lihat `visibleNavEntries`).
 *
 * Dideklarasikan sebagai fungsi supaya dapat diletakkan di dalam `mainNav`
 * tanpa masalah urutan inisialisasi konstanta.
 */
function administrationGroup(): NavGroup {
  return {
    type: "group",
    id: "administrasi",
    title: "Administrasi",
    icon: Settings,
    children: [
      {
        title: "Pengaturan",
        href: "/pengaturan",
        icon: Settings,
        description: "Preferensi aplikasi & akun",
        // `exact`: tanpa ini "/pengaturan" ikut aktif pada setiap sub-rute
        // administrasi, sehingga dua baris tampak aktif bersamaan.
        match: "exact",
        permissions: [
          "school.settings.read", "school.settings.update", "school.class_access.manage",
          "school.branding.update", "school.holidays.read", "school.holidays.create",
          "school.holidays.update", "school.holidays.delete", "school.holidays.export",
          "database.backup", "database.restore",
        ],
      },
      {
        title: "Periode Akademik",
        href: "/pengaturan/periode-akademik",
        icon: CalendarClock,
        description: "Persiapan dan pergantian semester sekolah",
        permissions: ["school.settings.read"],
      },
      {
        title: "Pengguna",
        href: "/pengaturan/pengguna",
        icon: UserCog,
        description: "Role, status, dan siklus hidup akun",
        permissions: [
          "accounts.read", "rbac.assignments.manage", "accounts.credentials.manage",
          "accounts.status.manage", "accounts.delete",
        ],
      },
      {
        title: "Akun Siswa",
        href: "/pengaturan/akun-siswa",
        icon: UserCog,
        description: "Buat akses pribadi yang terhubung ke identitas siswa",
        permissions: ["students.accounts.manage"],
      },
      {
        title: "Akses",
        href: "/pengaturan/akses",
        icon: ShieldCheck,
        description: "Role dan permission",
        permissions: ["rbac.roles.read", "rbac.roles.manage"],
      },
      {
        title: "Audit Akses",
        href: "/pengaturan/audit",
        icon: ScrollText,
        description: "Jejak perubahan role dan akun",
        permissions: ["rbac.audit.read"],
      },
    ],
  }
}

/**
 * Tindakan atas akun sendiri, ditampilkan di popover kartu akun pada bagian
 * bawah sidebar. Sengaja hanya berisi tujuan yang dimiliki setiap sesi sah;
 * menu administratif TIDAK boleh ditambahkan ke sini.
 */
export const accountNav: NavItem[] = [
  {
    title: "Profil Saya",
    href: "/profil",
    icon: CircleUserRound,
    description: "Kelola data diri dan keamanan akun",
  },
]

/** Flat list of every navigable destination (main + account). */
export const navItems: NavItem[] = [...flattenNav(mainNav), ...accountNav]

/** Backwards-compatible flat filter used by non-sidebar consumers. */
export function visibleNavItems(viewer: NavViewer): NavItem[] {
  return navItems.filter((item) => canSeeNavItem(item, viewer))
}
