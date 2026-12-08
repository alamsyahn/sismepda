import "dotenv/config"
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../app/generated/prisma/client"
import { databaseSchema } from "../lib/database-config"

test("local HTTP: public showcase shares active editorial content and revokes inactive photos", {
  skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 120000,
}, async () => {
  const connectionString = process.env.DATABASE_URL!
  const target = new URL(connectionString)
  assert.equal(target.pathname, "/sismepda_dev")
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: databaseSchema(connectionString) }) })
  const base = "http://localhost:3028"
  const path = "/api/e-uks/portal/showcase"
  const origin = "https://sipintar.smpn2blitar.sch.id"
  const marker = randomUUID().replaceAll("-", "")
  const heroId = `hero${marker}`, officerId = `officer${marker}`, facilityId = `facility${marker}`, hiddenId = `hidden${marker}`
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1kAAAAASUVORK5CYII=", "base64")
  const photo = { photoData: bytes, photoMimeType: "image/png", photoUpdatedAt: new Date(), photoFraming: { x: 30, y: 40, zoom: 1.2 } }
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3028"], {
    stdio: "ignore", env: { ...process.env, AUTH_URL: base, NEXTAUTH_URL: base, AUTH_TRUST_HOST: "true" },
  })
  const request = (suffix = "", method = "GET", requestOrigin = origin) => fetch(base + path + suffix, {
    method, headers: { Origin: requestOrigin }, redirect: "manual", signal: AbortSignal.timeout(15000),
  })
  try {
    let ready = false
    for (let attempt = 0; attempt < 60; attempt++) {
      ready = await fetch(base + "/login", { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false)
      if (ready) break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.ok(ready)
    await db.euksHeroImage.create({ data: { id: heroId, caption: "Ruang Fiktif", ...photo } })
    await db.euksHeroImage.create({ data: { id: hiddenId, active: false, caption: "Draf Fiktif", ...photo } })
    await db.euksOfficer.create({ data: { id: officerId, name: "Pengurus Fiktif", role: "Kader", category: "SISWA", ...photo } })
    await db.euksFacility.create({ data: { id: facilityId, name: "Bed Fiktif", slug: marker, quantity: 2, ...photo } })
    const response = await request()
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    assert.equal(response.headers.get("cache-control"), "private, no-store")
    const data = await response.json()
    assert.ok(data.images.some((row: { id: string }) => row.id === heroId))
    assert.ok(!data.images.some((row: { id: string }) => row.id === hiddenId))
    const officer = data.officers.find((row: { id: string }) => row.id === officerId)
    assert.equal(officer.category, "SISWA")
    assert.deepEqual(officer.photoFraming, photo.photoFraming)
    assert.deepEqual(Object.keys(officer).sort(), ["id", "name", "role", "category", "photoUrl", "photoFraming"].sort())
    for (const forbidden of ["photoData", "photoKey", "userId", "passwordHash", "studentId", "complaint", "treatment"]) assert.ok(!JSON.stringify(data).includes(`"${forbidden}"`))
    for (const [kind, id] of [["hero", heroId], ["officer", officerId], ["facility", facilityId]]) {
      const image = await request(`/${kind}/${id}/photo?v=1`)
      assert.equal(image.status, 200)
      assert.equal(image.headers.get("content-type"), "image/png")
      assert.equal(image.headers.get("cache-control"), "private, no-store")
      assert.equal(image.headers.get("x-content-type-options"), "nosniff")
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes)
    }
    assert.equal((await request(`/hero/${hiddenId}/photo`)).status, 404)
    assert.equal((await request(`/officer/missing/photo`)).status, 404)
    assert.equal((await request("", "OPTIONS")).headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS")
    assert.equal((await request("", "GET", "https://attacker.invalid")).headers.get("access-control-allow-origin"), null)
    await db.euksOfficer.update({ where: { id: officerId }, data: { name: "Pengurus Diperbarui Fiktif" } })
    assert.equal((await (await request()).json()).officers.find((row: { id: string }) => row.id === officerId).name, "Pengurus Diperbarui Fiktif")
    await db.euksOfficer.update({ where: { id: officerId }, data: { active: false } })
    assert.equal((await request(`/officer/${officerId}/photo`)).status, 404)
    assert.ok(!(await (await request()).json()).officers.some((row: { id: string }) => row.id === officerId))
    assert.equal((await fetch(base + "/api/e-uks/portal/profile")).status, 401)
    assert.equal((await fetch(base + "/api/e-uks/portal/student?section=visits")).status, 401)
  } finally {
    if (server.pid) {
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" })
      else server.kill("SIGTERM")
    }
    try {
      await db.euksHeroImage.deleteMany({ where: { id: { in: [heroId, hiddenId] } } })
      await db.euksOfficer.deleteMany({ where: { id: officerId } })
      await db.euksFacility.deleteMany({ where: { id: facilityId } })
    } finally { await db.$disconnect() }
  }
})
