/**
 * Metadata kebijakan rute untuk prefilter `authorized()` di `auth.ts`.
 *
 * CLIENT-SAFE: tidak mengimpor Prisma maupun sesi.
 *
 * Prefilter ini adalah GERBANG AUTENTIKASI KASAR, bukan otoritas otorisasi.
 * Keputusan yang mengikat selalu diambil ulang di server dari database.
 * Modul ini hanya menjawab satu pertanyaan: sebuah path boleh dilihat publik,
 * atau wajib login?
 *
 * FAIL CLOSED: path yang tidak dikenal diperlakukan sebagai permukaan
 * terlindungi (wajib login). Menambah halaman baru tidak pernah secara tidak
 * sengaja membuatnya publik — yang publik harus didaftarkan eksplisit di sini.
 */

export type RoutePolicy = "public" | "authenticated"

/// Permukaan yang memang harus terbaca tanpa login.
/// Setiap entri butuh alasan; tanpa alasan, jangan ditambahkan.
const PUBLIC_ROUTES: readonly {
  path: string
  method?: string
  reason: string
}[] = [
  {
    path: "/login",
    reason: "halaman masuk itu sendiri",
  },
  ...[
    "nutrition",
    "counseling",
    "scan",
    "me",
    "student",
    "magazines",
    "self",
    "password",
    "class-accounts",
  ].map((feature) => ({
    path: `/api/e-uks/portal/${feature}`,
    reason:
      "Handler mengotorisasi sendiri agar klien E-UKS menerima status JSON dan preflight lintas origin.",
  })),
  {
    path: "/api/e-uks/portal/profile",
    method: "GET",
    reason:
      "Handler memeriksa euks.content.read dan mengirim status JSON lintas origin.",
  },
  {
    path: "/app-logo",
    method: "GET",
    reason:
      "logo dipakai halaman login yang belum terautentikasi; PUT/DELETE tetap dijaga guard server",
  },
]

/**
 * Kebijakan untuk sebuah path.
 *
 * Pencocokan sengaja dibuat persis (bukan prefix) supaya sebuah entri publik
 * tidak pernah tanpa sengaja mempublikasikan seluruh subtree di bawahnya.
 */
export function routePolicy(path: string, method = "GET"): RoutePolicy {
  // SSE must reach its own current-RBAC guard, including JSON denials and CORS
  // preflight, rather than redirecting EventSource to an HTML login page.
  if (
    path === "/api/e-uks/portal/counseling/events" &&
    ["GET", "OPTIONS"].includes(method)
  )
    return "public"
  if (
    path === "/api/e-uks/portal/workspace" &&
    ["POST", "DELETE", "OPTIONS"].includes(method)
  )
    return "public"
  if (
    ["GET", "POST", "OPTIONS"].includes(method) &&
    [
      "/api/e-uks/portal/counseling/chat",
      "/api/e-uks/portal/counseling/attachment",
      "/api/e-uks/portal/counseling/push",
      "/api/e-uks/portal/guardian",
    ].includes(path)
  )
    return "public"
  // Aggregate endpoint returns JSON 401/403 through its own current-RBAC guard.
  if (
    path === "/api/e-uks/portal/overview" &&
    ["GET", "OPTIONS"].includes(method)
  )
    return "public"
  // SIPINTAR's read-only introduction shares active editorial E-UKS content.
  if (
    ["GET", "HEAD", "OPTIONS"].includes(method) &&
    (path === "/api/e-uks/portal/showcase" ||
      /^\/api\/e-uks\/portal\/showcase\/(hero|officer|facility)\/[a-zA-Z0-9_-]{1,80}\/photo$/.test(
        path,
      ))
  )
    return "public"
  // Public published media; the handler checks draft visibility itself.
  if (
    (method === "GET" || method === "OPTIONS") &&
    /^\/api\/e-uks\/portal\/magazines\/(?:[0-9a-f-]{36}|legacy-[0-9a-f]{10})\/asset$/.test(
      path,
    )
  )
    return "public"
  for (const route of PUBLIC_ROUTES) {
    if (route.path !== path) continue
    if (route.method && route.method !== method) continue
    return "public"
  }
  return "authenticated"
}

export function isPublicRoute(path: string, method = "GET"): boolean {
  return routePolicy(path, method) === "public"
}

/**
 * Modul inti (absensi, rekap, siswa, guru, wali kelas, buku kerja) TIDAK lagi
 * memiliki tapis otorisasi di lapisan ini.
 *
 * Sebelumnya ada daftar rute yang ditapis berdasarkan `User.role` di dalam JWT.
 * Daftar itu dihapus pada Phase 4: setiap halaman tersebut kini memanggil
 * `requirePermission()` di server, sehingga otoritasnya adalah database saat
 * ini. Menapis ulang di sini memakai klaim token akan membuat pencabutan/
 * pemberian hak baru berlaku hanya setelah pengguna keluar-masuk.
 */
