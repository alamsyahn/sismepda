import { strict as assert } from "node:assert"
import { test } from "node:test"

import { isPublicRoute, routePolicy } from "../lib/route-policy"

test("halaman login publik", () => {
  assert.equal(routePolicy("/login"), "public")
})

test("overview defers authentication to JSON handler without opening subtrees or writes", () => {
  const path = "/api/e-uks/portal/overview"
  assert.equal(routePolicy(path, "GET"), "public")
  assert.equal(routePolicy(path, "OPTIONS"), "public")
  assert.equal(routePolicy(path, "POST"), "authenticated")
  assert.equal(routePolicy(path + "/extra"), "authenticated")
})

test("logo publik hanya untuk GET", () => {
  assert.equal(isPublicRoute("/app-logo", "GET"), true)
  assert.equal(isPublicRoute("/app-logo", "PUT"), false)
  assert.equal(isPublicRoute("/app-logo", "DELETE"), false)
})

test("GET profil portal meneruskan pemeriksaan izin ke handler", () => {
  const profile = "/api/e-uks/portal/profile"
  assert.equal(isPublicRoute(profile, "GET"), true)
  assert.equal(isPublicRoute(profile, "POST"), false)
  assert.equal(isPublicRoute(profile + "/officers", "GET"), false)
})

test("permukaan tak dikenal fail closed sebagai terautentikasi", () => {
  for (const path of ["/", "/e-uks", "/fitur-baru", "/api/apa-pun", "/siswa/123"]) {
    assert.equal(routePolicy(path), "authenticated", `${path} tidak boleh publik`)
  }
})

test("entri publik tidak mempublikasikan subtree di bawahnya", () => {
  assert.equal(isPublicRoute("/login/reset"), false)
  assert.equal(isPublicRoute("/app-logo/besar", "GET"), false)
})

test("magazine handlers receive anonymous requests but unrelated subtrees stay protected", () => {
  assert.equal(isPublicRoute("/api/e-uks/portal/magazines", "POST"), true)
  const asset = "/api/e-uks/portal/magazines/00000000-0000-4000-8000-000000000001/asset"
  assert.equal(isPublicRoute(asset, "GET"), true)
  assert.equal(isPublicRoute(asset, "OPTIONS"), true)
  assert.equal(isPublicRoute(asset, "POST"), false)
  assert.equal(isPublicRoute(asset + "/extra", "GET"), false)
})

test("modul inti tidak lagi ditapis di lapisan ini", () => {
  // Tapis berbasis role di dalam JWT dihapus pada Phase 4: halaman-halaman ini
  // kini dijaga requirePermission() di server, sehingga pencabutan/pemberian
  // hak berlaku pada request berikutnya tanpa logout.
  for (const path of [
    "/siswa", "/guru", "/wali-kelas/input", "/supervisi-buku-kerja/kelola",
    "/bos", "/bos/akses", "/sarpras", "/e-uks", "/e-uks/pengaturan", "/pengaturan",
  ]) {
    assert.equal(routePolicy(path), "authenticated", `${path} tetap wajib login`)
    assert.equal(isPublicRoute(path), false, `${path} tidak boleh publik`)
  }
})

test("showcase exposes only read-only editorial routes and never the old protected photo routes", () => {
  for (const path of ["/api/e-uks/portal/showcase", "/api/e-uks/portal/showcase/hero/fictional-hero/photo", "/api/e-uks/portal/showcase/officer/fictional-officer/photo", "/api/e-uks/portal/showcase/facility/fictional-facility/photo"]) {
    for (const method of ["GET", "HEAD", "OPTIONS"]) assert.equal(isPublicRoute(path, method), true)
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(isPublicRoute(path, method), false)
    assert.equal(isPublicRoute(path + "/extra"), false)
  }
  for (const path of ["/api/e-uks/portal/showcase/student/fictional/photo", "/api/e-uks/officers/fictional/photo", "/api/e-uks/profile", "/api/e-uks/portal/showcase/officer/../photo"]) assert.equal(isPublicRoute(path), false)
})
test("counseling SSE defers GET authentication to its JSON/RBAC handler only", () => {
  const path = "/api/e-uks/portal/counseling/events"
  assert.equal(routePolicy(path, "GET"), "public")
  assert.equal(routePolicy(path, "OPTIONS"), "public")
  for (const method of ["POST", "PUT", "DELETE"])
    assert.equal(routePolicy(path, method), "authenticated")
  assert.equal(routePolicy(path + "/extra"), "authenticated")
})

test("counseling push reaches its own JSON authorization and CORS preflight", () => {
  const path = "/api/e-uks/portal/counseling/push"
  for (const method of ["GET", "POST", "OPTIONS"])
    assert.equal(routePolicy(path, method), "public")
  assert.equal(routePolicy(path, "DELETE"), "authenticated")
  assert.equal(routePolicy(path + "/extra"), "authenticated")
})
