import "dotenv/config"
import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { PrismaPg } from "@prisma/adapter-pg"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "../app/generated/prisma/client"
import { databaseSchema } from "../lib/database-config"
import { LEGACY_BACKFILL_KEY } from "../lib/rbac-legacy"
import { getPermission } from "../lib/rbac-permissions"
import { suggestedPeriod } from "../lib/academic-period"
import { requireSchoolDate, toPrismaDate, todayInSchoolTimeZone } from "../lib/school-date"

test("local HTTP periods: current grants, origin, stale settings, report/export parity and preserved rows", { skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 150000 }, async () => {
  const url = new URL(process.env.DATABASE_URL!)
  assert.equal(url.pathname, "/sismepda_dev")
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  const base = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema: databaseSchema(url.toString()) }) })
  const schema = "period_http_" + randomUUID().replaceAll("-", "")
  assert.match(schema, /^period_http_[a-f0-9]{32}$/)
  await base.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
  url.searchParams.set("schema", schema)
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema }) })
  const origin = "http://localhost:3027"
  const secret = randomUUID() + randomUUID()
  let server: ReturnType<typeof spawn> | undefined
  const today = todayInSchoolTimeZone(), year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7))
  const values = suggestedPeriod(`${month >= 7 ? year : year - 1}/${month >= 7 ? year + 1 : year}`, month >= 7 ? "Ganjil" : "Genap")!
  const date = (value: string) => toPrismaDate(requireSchoolDate(value))
  try {
    const migration = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url.toString() }, encoding: "utf8", timeout: 90000 })
    assert.equal(migration.status, 0)
    await db.schoolSetting.create({ data: { id: "default", academicYear: values.academicYear, semester: values.semester } })
    await db.rbacMigration.create({ data: { key: LEGACY_BACKFILL_KEY, status: "COMPLETED" } })
    const makeUser = async (keys: string[], key = randomUUID()) => {
      for (const permissionKey of keys) {
        const p = getPermission(permissionKey)!
        await db.permission.upsert({ where: { key: permissionKey }, update: {}, create: { key: p.key, resource: p.resource, action: p.action, scope: p.scope ?? null, label: p.label, module: p.module } })
      }
      const permissions = await db.permission.findMany({ where: { key: { in: keys } } })
      assert.equal(permissions.length, keys.length)
      const role = await db.role.create({ data: { key, name: "Period HTTP fixture", permissions: { create: permissions.map(p => ({ permissionId: p.id })) } } })
      const user = await db.user.create({ data: { name: "Period HTTP user", email: `${randomUUID()}@example.invalid`, passwordHash: "unusable", rbacRoles: { create: { roleId: role.id } } } })
      const cookie = "authjs.session-token=" + await encode({ secret, salt: "authjs.session-token", token: { id: user.id, sub: user.id }, maxAge: 600 })
      return { ...user, cookie, roleId: role.id }
    }
    const manager = await makeUser(["school.settings.read", "school.settings.update", "attendance.reports.read.all", "attendance.export.all"])
    const reader = await makeUser(["school.settings.read"])
    const denied = await makeUser([])
    const cls = await db.schoolClass.create({ data: { name: "Period scope A", grade: "VII", homeroomUserId: manager.id } })
    const student = await db.student.create({ data: { name: "Period HTTP student", nis: "period-http", classId: cls.id } })
    const oldDate = `${Number(values.academicYear.slice(0, 4)) - 1}-08-01`
    for (const attendanceDate of [values.start, oldDate]) {
      const day = await db.attendanceDay.create({ data: { classId: cls.id, date: date(attendanceDate), submittedById: manager.id } })
      await db.attendance.create({ data: { studentId: student.id, attendanceDayId: day.id, status: "HADIR" } })
    }
    server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3027"], { stdio: "ignore", env: { ...process.env, DATABASE_URL: url.toString(), AUTH_SECRET: secret, APP_ORIGIN: origin, AUTH_URL: origin, NEXTAUTH_URL: origin, AUTH_TRUST_HOST: "true" } })
    let ready = false
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(origin + "/login", { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break } } catch { /* start */ }
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    assert.ok(ready)
    const request = async (cookie: string, body?: object, requestOrigin = origin, path = "/api/admin/academic-periods") => fetch(origin + path, { method: body ? "POST" : "GET", headers: { Cookie: cookie, Origin: requestOrigin, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, redirect: "manual", signal: AbortSignal.timeout(15000) })
    assert.equal((await request(denied.cookie)).status, 403)
    assert.equal((await request(reader.cookie)).status, 200)
    const save = { action: "save", values, reason: "HTTP register existing period" }
    assert.equal((await request(reader.cookie, save)).status, 403)
    assert.equal((await request(manager.cookie, save, "https://untrusted.invalid")).status, 403)
    assert.equal((await request(manager.cookie, { ...save, values: { ...values, end: "invalid" } })).status, 400)
    const created = await request(manager.cookie, save)
    assert.equal(created.status, 200)
    const initialPeriod = await created.json()
    const edit = { ...save, id: initialPeriod.id, version: initialPeriod.version, reason: "HTTP revise draft calendar", values: { ...values, start: `${values.start.slice(0, 8)}02` } }
    const edited = await request(manager.cookie, edit)
    assert.equal(edited.status, 200)
    const period = await edited.json()
    assert.equal(period.version, initialPeriod.version + 1)
    assert.equal((await request(manager.cookie, edit)).status, 409)
    // Restore the initial boundary so the attendance fixture remains in scope.
    const restored = await request(manager.cookie, { ...save, id: period.id, version: period.version })
    assert.equal(restored.status, 200)
    assert.equal((await request(manager.cookie, { action: "preview", targetId: period.id, copyActivities: true })).status, 403)
    const preview = await (await request(manager.cookie, { action: "preview", targetId: period.id, copyActivities: false })).json()
    assert.deepEqual(preview.blockers, [])
    assert.equal((await request(manager.cookie, { action: "activate", targetId: period.id, copyActivities: false, token: preview.token, reason: "HTTP activate current semester" })).status, 200)
    const settings = await fetch(origin + "/api/admin/settings", { method: "PUT", headers: { Cookie: manager.cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ semester: values.semester === "Ganjil" ? "Genap" : "Ganjil" }) })
    assert.equal(settings.status, 409)
    const recap = await (await request(manager.cookie, undefined, origin, "/api/recap-students?period=active")).json()
    assert.equal(recap.students[0].hadir, 1)
    const all = await (await request(manager.cookie, undefined, origin, "/api/recap-students?period=all")).json()
    assert.equal(all.students[0].hadir, 2)
    const exported = await request(manager.cookie, undefined, origin, "/api/export?type=attendance_students&period=active")
    assert.equal(exported.status, 200)
    assert.ok((await exported.text()).includes("period-http"))
    assert.match(exported.headers.get("content-disposition") ?? "", new RegExp(values.semester))
    assert.equal((await request(reader.cookie, undefined, origin, "/api/recap-students")).status, 403)
    const page = await request(manager.cookie, undefined, origin, "/pengaturan/periode-akademik")
    assert.equal(page.status, 200)
    assert.ok((await page.text()).includes("Siapkan semester berikutnya"))
    await db.userRole.deleteMany({ where: { userId: manager.id } })
    assert.equal((await request(manager.cookie, save)).status, 403, "Revocation must take effect without a new session")
    assert.equal(await db.attendance.count(), 2)
    assert.equal(await db.student.count(), 1)
  } finally {
    if (server?.pid) {
      const stopped = once(server, "exit").catch(() => {})
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" })
      else server.kill("SIGTERM")
      await stopped
    }
    await db.$disconnect()
    await base.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`)
    await base.$disconnect()
  }
})
