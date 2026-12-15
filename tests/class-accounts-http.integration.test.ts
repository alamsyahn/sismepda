import "dotenv/config"
import { test } from "node:test"
import { strict as assert } from "node:assert"
import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../app/generated/prisma/client"
import { hash } from "bcryptjs"
import { encode } from "next-auth/jwt"
import { databaseSchema } from "../lib/database-config"
import { LEGACY_BACKFILL_KEY } from "../lib/rbac-legacy"

test(
  "class account HTTP: homeroom and school-wide RBAC, signed SELARAS requests, birth-date resets and revocation",
  { skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 210000 },
  async () => {
    const url = new URL(process.env.DATABASE_URL!)
    assert.equal(url.pathname, "/sismepda_dev")
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    const root = new PrismaClient({
      adapter: new PrismaPg(
        { connectionString: url.toString() },
        { schema: databaseSchema(url.toString()) },
      ),
    })
    const schema = "class_accounts_" + randomUUID().replaceAll("-", "")
    assert.match(schema, /^class_accounts_[a-f0-9]{32}$/)
    await root.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
    url.searchParams.set("schema", schema)
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url.toString() }, { schema }),
    })
    const base = "http://localhost:3054",
      portal = "https://sipintar.smpn2blitar.sch.id",
      secret = randomUUID() + randomUUID()
    const bridgeKey = randomBytes(32).toString("hex")
    let server: ReturnType<typeof spawn> | undefined
    const initial = "Fixture initial password 902!"
    try {
      const migrated = spawnSync(
        process.execPath,
        ["node_modules/prisma/build/index.js", "migrate", "deploy"],
        {
          env: { ...process.env, DATABASE_URL: url.toString() },
          encoding: "utf8",
          timeout: 90000,
        },
      )
      assert.equal(migrated.status, 0, "disposable migrations succeed")
      await db.rbacMigration.create({
        data: { key: LEGACY_BACKFILL_KEY, status: "COMPLETED" },
      })
      const role = async (key: string) =>
        db.role.upsert({
          where: { key },
          create: { key, name: key },
          update: {},
        })
      const guru = await role("guru"),
        siswa = await role("siswa"),
        admin = await role("system_admin"),
        operatorRole = await role("petugas_akun_kelas_fiktif")
      await role("wali_murid")
      const permission = await db.permission.findUniqueOrThrow({
        where: { key: "students.accounts.manage.assigned_classes" },
      })
      await db.rolePermission.upsert({
        where: {
          roleId_permissionId: { roleId: guru.id, permissionId: permission.id },
        },
        create: { roleId: guru.id, permissionId: permission.id },
        update: {},
      })
      const allPermission = await db.permission.findUniqueOrThrow({
        where: { key: "students.accounts.manage.all" },
      })
      assert.equal(await db.rolePermission.count({ where: { permissionId: allPermission.id } }), 0)
      await db.rolePermission.create({ data: { roleId: operatorRole.id, permissionId: allPermission.id } })
      const cookie = async (id: string, version = 0) =>
        "authjs.session-token=" +
        (await encode({
          secret,
          salt: "authjs.session-token",
          token: { id, sub: id, credentialVersion: version },
          maxAge: 1200,
        }))
      const teacher = async (name: string, isTeacher = true) =>
        db.user.create({
          data: {
            name,
            email: randomUUID() + "@example.invalid",
            passwordHash: await hash(initial, 4),
            isTeacher,
            rbacRoles: { create: { roleId: guru.id } },
          },
        })
      const ta = await teacher("Wali kelas A fiktif"),
        tb = await teacher("Wali kelas B fiktif"),
        none = await teacher("Guru tanpa kelas fiktif")
      const staff = (name: string, roleId: string) => db.user.create({
        data: {
          name, email: randomUUID() + "@example.invalid", passwordHash: "fixture-cookie-only",
          isTeacher: false, rbacRoles: { create: { roleId } },
        },
      })
      const schoolAdmin = await staff("Admin sistem fiktif", admin.id)
      const operator = await staff("Petugas akun kelas fiktif", operatorRole.id)
      const ca = await db.schoolClass.create({
          data: { name: "Kelas A fiktif", grade: "VII", homeroomUserId: ta.id },
        }),
        cb = await db.schoolClass.create({
          data: {
            name: "Kelas B fiktif",
            grade: "VIII",
            homeroomUserId: tb.id,
          },
        })
      const a = await db.student.create({
          data: {
            name: "Anak A fiktif",
            nis: "FA1001",
            classId: ca.id,
            birthDate: new Date("2013-06-05"),
          },
        }),
        b = await db.student.create({
          data: { name: "Anak B fiktif", nis: "FB2002", classId: cb.id, birthDate: new Date("2014-02-10") },
        })
      const aUser = await db.user.create({
        data: {
          name: a.name,
          passwordHash: await hash(initial, 4),
          studentId: a.id,
          rbacRoles: { create: { roleId: siswa.id } },
        },
      })
      const aCookie = await cookie(aUser.id),
        taCookie = await cookie(ta.id),
        tbCookie = await cookie(tb.id),
        noneCookie = await cookie(none.id),
        adminCookie = await cookie(schoolAdmin.id),
        operatorCookie = await cookie(operator.id)
      server = spawn(
        process.execPath,
        ["node_modules/next/dist/bin/next", "start", "--port", "3054"],
        {
          stdio: "ignore",
          windowsHide: true,
          env: {
            ...process.env,
            DATABASE_URL: url.toString(),
            AUTH_SECRET: secret,
            AUTH_URL: base,
            AUTH_TRUST_HOST: "true",
            SELARAS_CLASS_ACCOUNTS_KEY: bridgeKey,
          },
        },
      )
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(base + "/api/auth/csrf")).ok) break
        } catch {}
        await new Promise((r) => setTimeout(r, 300))
      }
      const call = async (
        session: string,
        expected: number,
        path = "/api/e-uks/portal/class-accounts",
        body?: unknown,
        origin = portal,
      ) => {
        const r = await fetch(base + path, {
          method: body === undefined ? "GET" : "POST",
          redirect: "manual",
          headers: {
            Cookie: session,
            Origin: origin,
            ...(body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
        assert.equal(r.status, expected, `${path.split("?")[0]} status`)
        if (path.startsWith("/api/e-uks/portal/"))
          assert.ok(r.headers.get("cache-control")?.includes("no-store"))
        return r.json()
      }
      const login = async (
        identifier: string,
        password: string,
        success = true,
        errorCode = "credentials",
      ) => {
        const csrf = await fetch(base + "/api/auth/csrf")
        const payload = await csrf.json()
        const csrfCookies = csrf.headers
          .getSetCookie()
          .map((v) => v.split(";")[0])
          .join("; ")
        const r = await fetch(base + "/api/auth/callback/credentials", {
          method: "POST",
          redirect: "manual",
          headers: {
            Cookie: csrfCookies,
            Origin: base,
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Auth-Return-Redirect": "1",
          },
          body: new URLSearchParams({
            csrfToken: payload.csrfToken,
            identifier,
            password,
            callbackUrl: base + "/",
          }),
        })
        const target = await r.json()
        const params = new URL(target.url).searchParams
        assert.equal(
          params.has("error"),
          !success,
          "credential login expected result",
        )
        if (!success) assert.equal(params.get("code"), errorCode)
        const session = r.headers
          .getSetCookie()
          .find((v) => v.startsWith("authjs.session-token="))
        if (success) assert.ok(session, "login returns a session")
        return session?.split(";")[0] ?? ""
      }
      const delegated = async (
        expected: number,
        operation: unknown,
        options: {
          id?: string; version?: number; expiresAt?: number; tamper?: boolean; origin?: string
        } = {},
      ) => {
        const body = JSON.stringify({
          actor: { id: options.id ?? ta.id, credentialVersion: options.version ?? 0 },
          expiresAt: options.expiresAt ?? Date.now() + 20_000,
          request: operation,
        })
        const signature = createHmac("sha256", Buffer.from(bridgeKey, "hex"))
          .update("selaras/class-accounts/v1\n").update(body).digest("hex")
        const response = await fetch(base + "/api/internal/selaras/class-accounts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Selaras-Class-Accounts ${signature}`,
            ...(options.origin ? { Origin: options.origin } : {}),
          },
          body: options.tamper ? body + " " : body,
        })
        assert.equal(response.status, expected, "signed request status")
        assert.equal(response.headers.get("Cache-Control"), "private, no-store")
        return response.json()
      }
      await call("", 401)
      const invalidLogin = "fixture-rate-limit-" + randomUUID()
      for (let attempt = 0; attempt < 10; attempt++)
        await login(invalidLogin, initial, false)
      await login(invalidLogin, initial, false, "login_rate_limited")
      await call(noneCookie, 403)
      await call(aCookie, 403)
      await call(
        taCookie,
        400,
        "/api/e-uks/portal/class-accounts?classId=" + cb.id,
      )
      const roster = await call(taCookie, 200)
      const resetPolicy = "student_birth_date"
      const searchPath = "/api/e-uks/portal/class-accounts/search"
      assert.equal(roster.resetPolicy, resetPolicy)
      assert.equal(roster.scope, "assigned_classes")
      const resetStudent = { studentId: a.id, kind: "student", action: "reset", resetPolicy }
      const read = { operation: "roster" }
      assert.deepEqual(await delegated(200, read), roster)
      await delegated(401, read, { tamper: true })
      await delegated(401, read, { expiresAt: Date.now() - 1 })
      await delegated(401, read, { origin: portal })
      await delegated(401, read, { version: 1 })
      await delegated(403, read, { id: none.id })
      await delegated(403, read, { id: aUser.id })
      await call(taCookie, 403, searchPath, { classId: cb.id })
      await call(taCookie, 403, searchPath, {})
      await delegated(403, { ...read, criteria: { classId: cb.id } })
      await call(aCookie, 403, searchPath, { query: a.name })
      await call(adminCookie, 403, searchPath, { query: "fiktif" }, "https://foreign.invalid")
      await call(adminCookie, 400, searchPath, { userId: aUser.id, page: 1 })
      assert.equal((await call(adminCookie, 200, "/api/e-uks/portal/me")).capabilities.classAccounts, true)
      assert.equal((await call(operatorCookie, 200, "/api/e-uks/portal/me")).capabilities.classAccounts, true)
      const allRoster = await call(adminCookie, 200)
      assert.equal(allRoster.scope, "all")
      assert.equal(allRoster.schoolClass, null)
      assert.deepEqual(allRoster.students.map((row: { schoolClass: { id: string } }) => row.schoolClass.id), [ca.id, cb.id])
      assert.deepEqual(allRoster.classes.filter((row: { id: string }) => [ca.id, cb.id].includes(row.id)), [
        { id: ca.id, name: ca.name },
        { id: cb.id, name: cb.name },
      ])
      const nisCriteria = { query: "b200", page: 1 }
      const found = await call(operatorCookie, 200, searchPath, nisCriteria)
      assert.deepEqual(found.students.map((row: { id: string }) => row.id), [b.id])
      assert.deepEqual(await delegated(200, { ...read, criteria: nisCriteria }, { id: operator.id }), found)
      const byName = await call(adminCookie, 200, searchPath, { query: "NaK", classId: ca.id })
      assert.deepEqual(byName.students.map((row: { id: string }) => row.id), [a.id])
      assert.equal((await call(adminCookie, 200, searchPath, { query: "%" })).students.length, 0)
      assert.ok(!JSON.stringify(allRoster).includes("birthDate"))
      await db.student.createMany({
        data: Array.from({ length: 31 }, (_, index) => ({
          name: `Paginasi Fiktif ${String(index).padStart(2, "0")}`,
          nis: `PAGE${index}`,
          classId: cb.id,
        })),
      })
      const firstPage = await call(adminCookie, 200, searchPath, { query: "Paginasi" })
      const secondPage = await call(adminCookie, 200, searchPath, { query: "Paginasi", page: 2 })
      assert.deepEqual(firstPage.pagination, { page: 1, hasNext: true })
      assert.deepEqual(secondPage.pagination, { page: 2, hasNext: false })
      assert.equal(firstPage.students.length, 30)
      assert.equal(secondPage.students.length, 1)
      assert.ok(firstPage.students.every((row: { id: string }) => row.id !== secondPage.students[0].id))
      await delegated(404, {
        operation: "mutate",
        command: { ...resetStudent, studentId: b.id },
      })
      assert.deepEqual(
        roster.students.map((s: { id: string }) => s.id),
        [a.id],
      )
      assert.equal(roster.students[0].student.state, "existing")
      assert.ok(!JSON.stringify(roster).includes("passwordHash"))
      await call(taCookie, 404, undefined, {
        studentId: b.id,
        kind: "student",
        action: "create",
      })
      await call(tbCookie, 404, undefined, resetStudent)
      await call(taCookie, 400, undefined, {
        ...resetStudent,
        userId: tb.id,
      })
      await call(taCookie, 400, undefined, {
        ...resetStudent,
        password: "05061",
      })
      const staleClient = await call(taCookie, 409, undefined, {
        studentId: a.id, kind: "student", action: "reset",
      })
      assert.match(staleClient.error, /Muat ulang/)
      await call(aCookie, 200, "/api/e-uks/portal/me")
      await call(
        taCookie,
        403,
        undefined,
        { studentId: a.id, kind: "guardian", action: "create" },
        "https://foreign.invalid",
      )
      const created = await call(taCookie, 200, undefined, {
        studentId: a.id,
        kind: "guardian",
        action: "create",
      })
      assert.equal(created.login, "wali-" + a.nis)
      assert.ok(created.temporaryPassword.length >= 15)
      assert.ok(new Date(created.expiresAt) > new Date())
      const link = await db.studentGuardianAccount.findUniqueOrThrow({
        where: { studentId: a.id },
      })
      assert.equal(await db.studentGuardianAccount.count(), 1)
      await assert.rejects(() =>
        db.studentGuardianAccount.create({
          data: { studentId: a.id, userId: tb.id },
        }),
      )
      await call(taCookie, 409, undefined, {
        studentId: a.id,
        kind: "guardian",
        action: "create",
      })
      let guardianSession = await login(
        created.login,
        created.temporaryPassword,
      )
      let me = await call(guardianSession, 200, "/api/e-uks/portal/me")
      assert.equal(me.passwordChangeRequired, true)
      assert.ok(
        Object.values(me.capabilities).every((value) => value === false),
      )
      for (const path of [
        "/api/e-uks/portal/guardian?section=visits",
        "/api/e-uks/portal/counseling/chat?view=threads",
        "/api/e-uks/portal/self?section=profile",
        "/api/e-uks/portal/class-accounts",
      ])
        await call(guardianSession, 428, path)
      const page = await fetch(base + "/e-uks", {
        headers: { Cookie: guardianSession },
        redirect: "manual",
      })
      assert.ok([302, 303, 307].includes(page.status))
      assert.equal(
        new URL(page.headers.get("location")!).pathname,
        "/ganti-password",
      )
      await call(guardianSession, 400, "/api/e-uks/portal/password", {
        currentPassword: "wrong",
        newPassword: "aaaaaa",
      })
      await call(guardianSession, 400, "/api/e-uks/portal/password", {
        currentPassword: created.temporaryPassword,
        newPassword: "short",
      })
      await call(guardianSession, 200, "/api/e-uks/portal/password", {
        currentPassword: created.temporaryPassword,
        newPassword: "aaaaaa",
      })
      await call(guardianSession, 401, "/api/e-uks/portal/me")
      await login(created.login, created.temporaryPassword, false)
      guardianSession = await login(
        created.login,
        "aaaaaa",
      )
      me = await call(guardianSession, 200, "/api/e-uks/portal/me")
      assert.equal(me.capabilities.guardian, true)
      assert.equal(me.passwordChangeRequired, false)
      const health = await call(
        guardianSession,
        200,
        "/api/e-uks/portal/guardian?section=visits",
      )
      assert.equal(health.child.name, a.name)
      await call(
        guardianSession,
        403,
        "/api/e-uks/portal/counseling/chat?view=threads",
      )
      await db.student.update({ where: { id: a.id }, data: { birthDate: null } })
      const missingDate = await call(taCookie, 409, undefined, resetStudent)
      assert.match(missingDate.error, /Tanggal lahir/)
      await call(aCookie, 200, "/api/e-uks/portal/me")
      await db.student.update({ where: { id: a.id }, data: { birthDate: a.birthDate } })
      const dob = "050613"
      const reset = await call(taCookie, 200, undefined, resetStudent)
      assert.deepEqual(reset, { saved: true, login: a.nis, temporaryPassword: null, expiresAt: null })
      await call(aCookie, 401, "/api/e-uks/portal/me")
      await login(a.nis!, initial, false)
      const tempStudent = await login(a.nis!, dob)
      await call(tempStudent, 428, "/api/e-uks/portal/student?section=card")
      await call(tempStudent, 200, "/api/e-uks/portal/password", {
        currentPassword: dob,
        newPassword: "FA1001",
      })
      const privateStudent = await login(a.nis!, "FA1001")
      await call(privateStudent, 200, "/api/e-uks/portal/self?section=profile")
      // Resetting guardian leaves the child's credentials/session intact.
      const resetGuardian = await delegated(200, {
        operation: "mutate",
        command: { ...resetStudent, kind: "guardian" },
      }, { id: operator.id })
      assert.deepEqual(resetGuardian, { saved: true, login: created.login, temporaryPassword: null, expiresAt: null })
      await call(guardianSession, 401, "/api/e-uks/portal/me")
      await call(privateStudent, 200, "/api/e-uks/portal/me")
      const guardian = await db.user.update({
        where: { id: link.userId },
        data: { passwordResetAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) },
      })
      assert.equal(guardian.temporaryPasswordExpiresAt, null)
      const expired = await login(created.login, dob)
      await call(expired, 428, "/api/e-uks/portal/guardian?section=visits")
      await db.user.update({
        where: { id: link.userId },
        data: { temporaryPasswordExpiresAt: new Date(Date.now() - 1000) },
      })
      await call(expired, 401, "/api/e-uks/portal/me")
      await login(created.login, dob, false)
      // Existing DOB defaults are restricted even with an already issued cookie.
      await db.user.update({
        where: { id: aUser.id },
        data: {
          passwordHash: await hash("050613", 4),
          credentialReviewedAt: null,
          passwordChangeRequired: false,
          temporaryPasswordExpiresAt: null,
        },
      })
      const legacy = await cookie(
        aUser.id,
        (await db.user.findUniqueOrThrow({ where: { id: aUser.id } }))
          .credentialVersion,
      )
      await call(legacy, 428, "/api/e-uks/portal/student?section=card")
      assert.equal(
        (await call(legacy, 200, "/api/e-uks/portal/me"))
          .passwordChangeRequired,
        true,
      )
      // No reset of privileged mixed-role targets, even when linked to this child.
      await db.userRole.create({ data: { userId: aUser.id, roleId: admin.id } })
      await call(taCookie, 403, undefined, resetStudent)
      await call(adminCookie, 403, undefined, resetStudent)
      await db.userRole.delete({
        where: { userId_roleId: { userId: aUser.id, roleId: admin.id } },
      })
      // Moving a child immediately revokes the previous homeroom's authority.
      await db.student.update({ where: { id: a.id }, data: { classId: cb.id } })
      await call(taCookie, 404, undefined, resetStudent)
      assert.equal((await call(taCookie, 200)).students.length, 0)
      await db.userRole.delete({
        where: { userId_roleId: { userId: tb.id, roleId: guru.id } },
      })
      await call(tbCookie, 403)
      await delegated(403, read, { id: tb.id })
      await db.rolePermission.delete({
        where: { roleId_permissionId: { roleId: operatorRole.id, permissionId: allPermission.id } },
      })
      await call(operatorCookie, 403, searchPath, { query: "FA1001" })
      await delegated(403, { operation: "mutate", command: resetStudent }, { id: operator.id })
      const schoolReset = await call(adminCookie, 200, undefined, resetStudent)
      assert.equal(schoolReset.expiresAt, null)
      assert.equal(schoolReset.temporaryPassword, null)
      const schoolResetUser = await db.user.findUniqueOrThrow({ where: { id: aUser.id } })
      assert.equal(schoolResetUser.temporaryPasswordExpiresAt, null)
      assert.equal(schoolResetUser.passwordChangeRequired, true)
      const logs = await db.auditLog.findMany({
        where: { entity: "UserAuthority" },
        select: { before: true, after: true, summary: true },
      })
      const audit = JSON.stringify(logs)
      for (const sensitive of [
        created.temporaryPassword,
        dob,
        "passwordHash",
      ])
        assert.ok(!audit.includes(sensitive))
      assert.ok(logs.length >= 5)

      if (process.env.SIPINTAR_CLASS_BROWSER_CHECK) {
        // Fresh independent fixture for the real frontend bridge.
        await db.userRole.create({ data: { userId: tb.id, roleId: guru.id } })
        const bridge = spawnSync(
          process.execPath,
          [process.env.SIPINTAR_CLASS_BROWSER_CHECK],
          {
            windowsHide: true,
            encoding: "utf8",
            timeout: 80000,
            input: JSON.stringify({
              base,
              teacher: tbCookie,
              administrator: adminCookie,
              schoolClass: cb.name,
              studentId: b.id,
              login: b.nis,
              resetPassword: "100214",
            }),
          },
        )
        assert.equal(bridge.status, 0, "native class browser: " + bridge.stderr)
        assert.ok(bridge.stdout.includes("NATIVE_CLASS_ACCOUNTS=OK"))
      }
    } finally {
      if (server?.pid) {
        if (process.platform === "win32")
          spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
            stdio: "ignore",
          })
        else {
          server.kill("SIGTERM")
          await once(server, "exit").catch(() => {})
        }
      }
      await db.$disconnect()
      await root.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`)
      await root.$disconnect()
    }
  },
)
