import "dotenv/config"
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { PrismaPg } from "@prisma/adapter-pg"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "../app/generated/prisma/client"
import { databaseSchema } from "../lib/database-config"

const origin = "https://sipintar.smpn2blitar.sch.id"
test("local native SIPINTAR: admin gets every UKS page, safe session handoff, original data/actions and revocation", {
 skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 180000,
}, async () => {
 const connectionString = process.env.DATABASE_URL!, target = new URL(connectionString)
 assert.equal(target.pathname, "/sismepda_dev")
 assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))
 const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: databaseSchema(connectionString) }) })
 const base = "http://localhost:3031", marker = randomUUID(), users: string[] = [], students: string[] = []
 let classId: string | undefined, adminId: string | undefined
 const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3031"], { stdio: "ignore", env: { ...process.env, APP_ORIGIN: base, AUTH_URL: base, NEXTAUTH_URL: base, AUTH_TRUST_HOST: "true" } })
 async function account(admin: boolean) {
   const role = admin ? await db.role.findUniqueOrThrow({ where: { key: "system_admin" }, select: { id: true } }) : null
   const user = await db.user.create({ data: { name: "Admin Fiktif SIPINTAR", email: `${randomUUID()}@example.invalid`, passwordHash: "fixture-disabled", ...(role ? { rbacRoles: { create: { roleId: role.id } } } : {}) } })
   users.push(user.id)
   const cookie = "authjs.session-token=" + await encode({ secret: process.env.AUTH_SECRET!, salt: "authjs.session-token", token: { id: user.id, sub: user.id }, maxAge: 600 })
   return { user, cookie }
 }
 const call = (path: string, cookie = "", init: RequestInit = {}) => fetch(base + path, { ...init, redirect: "manual", headers: { Cookie: cookie, Origin: origin, "X-Sipintar-Workspace": "1", ...init.headers } })
 try {
   let ready = false
   for (let i = 0; i < 60; i++) { ready = await fetch(base + "/login", { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false); if (ready) break; await new Promise(resolve => setTimeout(resolve, 500)) }
   assert.ok(ready)
   const admin = await account(true), denied = await account(false); adminId = admin.user.id
   const schoolClass = await db.schoolClass.create({ data: { name: "VIII FIKTIF SIPINTAR " + marker, grade: "VIII" } }); classId = schoolClass.id
   const student = await db.student.create({ data: { name: "Alya Uji SIPINTAR", nis: "SIP-" + marker, classId, gender: "PEREMPUAN", birthDate: new Date("2012-01-01T00:00:00Z") } }); students.push(student.id)
   await db.studentHealthMeasurement.create({ data: { studentId: student.id, measuredAt: new Date("2026-12-01T00:00:00Z"), heightCm: 155, weightKg: 45, note: "Pengukuran fiktif SIPINTAR", isSynthetic: true } })
   await db.euksVisit.create({ data: { studentId: student.id, occurredAt: new Date("2026-12-01T00:00:00Z"), complaint: "Keluhan fiktif SIPINTAR", treatment: "Tindakan fiktif SIPINTAR", isSynthetic: true } })
   await db.attendanceDay.create({ data: { classId, date: new Date("2026-12-01T00:00:00Z"), submittedById: admin.user.id, attendances: { create: { studentId: student.id, status: "SAKIT", note: "Sakit fiktif SIPINTAR" } } } })
   const meResponse = await call("/api/e-uks/portal/me", admin.cookie); assert.equal(meResponse.status, 200)
   const me = await meResponse.json()
   assert.equal(me.workspace.isAdmin, true)
   assert.equal(me.capabilities.workspace, true)
   assert.ok(me.workspace.menu.length >= 9)
   const endpoint = "/api/e-uks/portal/workspace"
   const issue = (cookie: string, destination: string, requestOrigin = origin) => call(endpoint, cookie, { method: "POST", headers: { "Content-Type": "application/json", Origin: requestOrigin }, body: JSON.stringify({ target: destination }) })
   assert.equal((await issue("", "/e-uks")).status, 401)
   assert.equal((await issue(denied.cookie, "/e-uks/pengaturan")).status, 403)
   assert.equal((await issue(admin.cookie, "https://example.invalid/e-uks")).status, 403)
   assert.equal((await issue(admin.cookie, "/e-uks", "https://example.invalid")).status, 403)
   const issued = await issue(admin.cookie, `/e-uks/pantauan-kesehatan?studentId=${student.id}&classId=${classId}`)
   assert.equal(issued.status, 200)
   assert.equal(issued.headers.get("cache-control"), "private, no-store")
   const { ticket } = await issued.json()
   const exchange = await call(endpoint, "", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ticket }) })
   assert.equal(exchange.status, 303)
   assert.ok(exchange.headers.get("location")?.startsWith("/e-uks/pantauan-kesehatan?"))
   const setCookie = exchange.headers.getSetCookie().find(value => value.startsWith("authjs.session-token="))!
   assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /SameSite=Lax/); assert.match(setCookie, /Max-Age=3600/)
   const workspaceCookie = setCookie.split(";")[0]
   assert.equal((await call(endpoint, "", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ticket: ticket + "tampered" }) })).status, 401)
   const suffixes: Record<string, string> = {
     "/e-uks/pantauan-kesehatan": `?studentId=${student.id}&classId=${classId}`,
     "/e-uks/pantauan-kesehatan-kelas": `?classId=${classId}&from=2026-12-01&to=2026-12-08`,
     "/e-uks/kebugaran": `?classId=${classId}&testedAt=2026-12-01`,
     "/e-uks/menstruasi-mingguan": `?classId=${classId}&weekStart=2026-12-07`,
   }
   for (const item of me.workspace.menu) {
     const response = await call(item.href + (suffixes[item.href] ?? ""), workspaceCookie)
     assert.equal(response.status, 200, item.href)
     const html = await response.text()
     assert.match(html, /sipintar-workspace/)
     assert.match(html, /RUANG PENGELOLAAN UKS/)
     assert.ok(!html.includes('class="fixed inset-y-0 left-0 z-30 hidden w-64'))
     if (item.href === "/e-uks/pantauan-kesehatan") { assert.ok(html.includes(student.name)); assert.ok(html.includes("Sakit fiktif SIPINTAR")); assert.ok(html.includes("Keluhan fiktif SIPINTAR")); assert.ok(html.includes("155")) }
   }
   const visit = await call("/api/e-uks/visits", workspaceCookie, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ studentId: student.id, occurredAt: "2026-12-02", complaint: "Keluhan melalui SIPINTAR", treatment: "Tindakan melalui SIPINTAR", notify: false }) })
   assert.equal(visit.status, 201)
   const result = await visit.json()
   assert.equal((await db.euksVisit.findUniqueOrThrow({ where: { id: result.id } })).complaint, "Keluhan melalui SIPINTAR")
   const updated = await call(`/api/e-uks/visits/${result.id}`, workspaceCookie, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ occurredAt: "2026-12-02", complaint: "Keluhan diperbarui fiktif", treatment: "Tindakan diperbarui fiktif", followUp: "Kembali ke kelas" }) })
   assert.equal(updated.status, 200)
   assert.equal((await call(`/api/e-uks/visits/${result.id}`, workspaceCookie, { method: "DELETE" })).status, 200)
   const fitness = await call("/api/e-uks/fitness", workspaceCookie, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ classId, testedAt: "2026-12-01", protocol: "BEEP_20M_OTHER", audioLabel: "Audio fiktif SIPINTAR", rows: [{ studentId: student.id, version: 0, status: "TESTED", level: 3, shuttle: 2, note: "Hasil fiktif" }] }) })
   assert.equal(fitness.status, 200)
   assert.equal((await db.fitnessResult.findFirstOrThrow({ where: { studentId: student.id } })).level, 3)
   const menstruation = await call("/api/e-uks/menstruation", workspaceCookie, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "profile", requestId: randomUUID(), studentId: student.id, version: 0, neverMenstruated: true }) })
   assert.ok([200, 201].includes(menstruation.status))
   assert.equal((await (await call(`/api/e-uks/menstruation?studentId=${student.id}`, workspaceCookie)).json()).profile.neverMenstruated, true)
   const document = new FormData()
   document.set("title", "Dokumen fiktif " + marker); document.set("category", "SK"); document.set("schoolYear", "2026/2027"); document.set("visibility", "internal")
   document.set("file", new File(["%PDF-1.7\n% Fiktif\n%%EOF\n"], "Dokumen Fiktif.pdf", { type: "application/pdf" }))
   assert.equal((await call("/api/e-uks/documents", workspaceCookie, { method: "POST", body: document })).status, 201)
   if (process.env.SIPINTAR_BROWSER_CHECK) {
     const browser = spawn(process.execPath, [process.env.SIPINTAR_BROWSER_CHECK], { stdio: ["pipe", "pipe", "pipe"], env: process.env })
     let output = "", errors = ""
     browser.stdout.on("data", chunk => { output += chunk })
     browser.stderr.on("data", chunk => { errors += chunk })
     browser.stdin.end(JSON.stringify({ base, cookie: workspaceCookie, classId, studentId: student.id }))
     const code = await new Promise<number | null>(resolve => browser.on("exit", resolve))
     assert.equal(code, 0, errors.slice(-2500))
     assert.match(output, /NATIVE_WORKSPACE_BROWSER_PASSED/)
   }
   const cleared = await call(endpoint, workspaceCookie, { method: "DELETE" })
   assert.equal(cleared.status, 200)
   assert.ok(cleared.headers.getSetCookie().every(value => value.includes("Max-Age=0")))
   await db.userRole.deleteMany({ where: { userId: admin.user.id } })
   const revoked = await call("/api/e-uks/portal/me", workspaceCookie)
   assert.equal((await revoked.json()).capabilities.workspace, false)
   const revokedPage = await call(`/e-uks/pantauan-kesehatan?studentId=${student.id}`, workspaceCookie)
   const revokedHtml = await revokedPage.text()
   // A streamed Next response can carry the redirect in HTML after headers.
   assert.ok(revokedPage.status === 307 || (revokedPage.status === 200 && /NEXT_REDIRECT|http-equiv="refresh"/.test(revokedHtml)))
   assert.ok(!revokedHtml.includes(student.name))
   assert.ok(!revokedHtml.includes("Sakit fiktif SIPINTAR"))
 } finally {
   if (server.pid) spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" })
   await db.euksVisit.deleteMany({ where: { studentId: { in: students } } })
   await db.studentHealthMeasurement.deleteMany({ where: { studentId: { in: students } } })
   await db.menstruationHistory.deleteMany({ where: { studentId: { in: students } } })
   await db.menstruationConflict.deleteMany({ where: { studentId: { in: students } } })
   await db.menstruationRecord.deleteMany({ where: { studentId: { in: students } } })
   await db.menstruationRequest.deleteMany({ where: { actorId: { in: users } } })
   await db.euksDocument.deleteMany({ where: { title: "Dokumen fiktif " + marker } })
   if (classId) await db.fitnessSession.deleteMany({ where: { classId } })
   if (classId) await db.attendanceDay.deleteMany({ where: { classId } })
   await db.student.deleteMany({ where: { id: { in: students } } })
   if (adminId) await db.auditLog.deleteMany({ where: { actorId: adminId } })
   await db.user.deleteMany({ where: { id: { in: users } } })
   if (classId) await db.schoolClass.delete({ where: { id: classId } })
   await db.$disconnect()
 }
})
