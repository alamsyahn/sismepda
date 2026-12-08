import "dotenv/config"
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { PrismaPg } from "@prisma/adapter-pg"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "../app/generated/prisma/client"
import { databaseSchema } from "../lib/database-config"

test("local HTTP summary: current grants, independent datasets, filters, aggregate privacy and revocation", {
  skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 120000,
}, async () => {
  const connectionString = process.env.DATABASE_URL!
  const target = new URL(connectionString)
  assert.equal(target.pathname, "/sismepda_dev")
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: databaseSchema(connectionString) }) })
  const base = "http://localhost:3029", origin = "https://sipintar.smpn2blitar.sch.id"
  const marker = randomUUID(), userIds: string[] = [], roleIds: string[] = [], studentIds: string[] = []
  let classId: string | undefined
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3029"], { stdio: "ignore", env: { ...process.env, AUTH_URL: base, NEXTAUTH_URL: base, AUTH_TRUST_HOST: "true" } })
  async function account(keys: string[]) {
    const permissions = await db.permission.findMany({ where: { key: { in: keys } }, select: { id: true } })
    assert.equal(permissions.length, keys.length)
    const role = await db.role.create({ data: { key: `summary-${randomUUID()}`, name: "Peran Ringkasan Fiktif", permissions: { create: permissions.map(item => ({ permissionId: item.id })) } } })
    roleIds.push(role.id)
    const user = await db.user.create({ data: { name: "Petugas Fiktif", email: `${randomUUID()}@example.invalid`, passwordHash: "fixture-disabled", rbacRoles: { create: { roleId: role.id } } } })
    userIds.push(user.id)
    return { role, cookie: "authjs.session-token=" + await encode({ secret: process.env.AUTH_SECRET!, salt: "authjs.session-token", token: { id: user.id, sub: user.id }, maxAge: 600 }) }
  }
  async function call(path: string, cookie = "", expected = 200) {
    const response = await fetch(base + "/api/e-uks/portal/" + path, { headers: { Cookie: cookie, Origin: origin }, redirect: "manual" })
    assert.equal(response.status, expected, path)
    assert.equal(response.headers.get("cache-control"), "private, no-store")
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    return response.json()
  }
  try {
    let ready = false
    for (let attempt = 0; attempt < 60; attempt++) {
      ready = await fetch(base + "/login", { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false)
      if (ready) break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.ok(ready)
    const overview = await account(["euks.overview.read"]), nutrition = await account(["euks.measurements.read"]), neither = await account([])
    await call("overview", "", 401)
    await call("overview", nutrition.cookie, 403)
    await call("nutrition", overview.cookie, 403)
    await call("overview", neither.cookie, 403)
    const me = await call("me", overview.cookie)
    assert.equal(me.capabilities.summary, true)
    assert.equal(me.capabilities.overview, true)
    assert.equal(me.capabilities.nutrition, false)
    await call("overview?from=2026-12-01", overview.cookie, 400)
    await call("overview?from=2026-12-02&to=2026-12-01", overview.cookie, 400)
    await call("overview?classId=unknown", overview.cookie, 400)
    const from = "2099-01-01", to = "2099-01-31"
    const path = `overview?from=${from}&to=${to}`
    const baseline = await call(path, overview.cookie)
    const schoolClass = await db.schoolClass.create({ data: { name: `VIII FIKTIF ${marker}`, grade: "VIII" } }); classId = schoolClass.id
    const student = await db.student.create({ data: { name: "Siswa Ringkasan Fiktif", nis: `summary-${marker}`, classId } }); studentIds.push(student.id)
    await db.euksVisit.createMany({ data: [1, 2].map(day => ({ studentId: student.id, occurredAt: new Date(`2099-01-0${day}T00:00:00Z`), complaint: "Keluhan fiktif", treatment: "Tindakan fiktif", isSynthetic: true })) })
    const result = await call(path, overview.cookie)
    assert.equal(result.total, baseline.total + 2)
    assert.equal(result.students, baseline.students + 1)
    assert.equal(result.monthly.reduce((sum: number, row: { count: number }) => sum + row.count, 0), result.total)
    assert.equal((await call("overview?from=2099-01-02&to=2099-01-02", overview.cookie)).total, 1)
    for (const identity of [student.id, student.name, student.nis]) if (identity) assert.ok(!JSON.stringify(result).includes(identity))
    const snapshot = await call("nutrition", nutrition.cookie)
    assert.equal(snapshot.all.reduce((sum: number, count: number) => sum + count, 0), snapshot.summary.measuredStudents)
    assert.equal(snapshot.summary.classes.reduce((sum: number, row: { students: number }) => sum + row.students, 0), snapshot.summary.totalStudents)
    assert.ok(snapshot.summary.classes.some((row: { classId: string }) => row.classId === classId))
    await db.rolePermission.deleteMany({ where: { roleId: overview.role.id } })
    await call("overview", overview.cookie, 403)
    assert.equal((await call("me", overview.cookie)).capabilities.summary, false)
  } finally {
    if (server.pid) spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" })
    await db.euksVisit.deleteMany({ where: { studentId: { in: studentIds } } })
    await db.student.deleteMany({ where: { id: { in: studentIds } } })
    await db.user.deleteMany({ where: { id: { in: userIds } } })
    await db.role.deleteMany({ where: { id: { in: roleIds } } })
    if (classId) await db.schoolClass.delete({ where: { id: classId } })
    await db.$disconnect()
  }
})
