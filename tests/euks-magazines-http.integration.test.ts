import "dotenv/config"
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { PrismaPg } from "@prisma/adapter-pg"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "../app/generated/prisma/client"
import { databaseSchema } from "../lib/database-config"
import { builtinMagazines } from "../lib/euks-magazines"

test("local HTTP: magazine publishing, file policy, drafts, conflicts and live RBAC", {
  skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 180000,
}, async () => {
  const connectionString = process.env.DATABASE_URL!
  const target = new URL(connectionString)
  assert.equal(target.pathname, "/sismepda_dev")
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))
  const secret = process.env.AUTH_SECRET!
  assert.ok(secret)
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: databaseSchema(connectionString) }) })
  const base = "http://localhost:3024"
  const portalOrigin = "https://sipintar.smpn2blitar.sch.id"
  const path = "/api/e-uks/portal/magazines"
  const marker = randomUUID()
  const userIds: string[] = []
  const magazineIds: string[] = []
  let roleId: string | undefined
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3024"], {
    stdio: "ignore", env: { ...process.env, AUTH_URL: base, NEXTAUTH_URL: base, AUTH_TRUST_HOST: "true" },
  })
  async function request(suffix = "", cookie = "", body?: FormData, origin = portalOrigin) {
    return fetch(base + path + suffix, { method: body ? "POST" : "GET", body, headers: { Cookie: cookie, Origin: origin }, redirect: "manual", signal: AbortSignal.timeout(30000) })
  }
  function form(id: string, version: number, type = "heyzine", published = false, url = "https://heyzine.com/flip-book/ebb6b60899.html") {
    const result = new FormData()
    Object.entries({ action: "save", id, version: String(version), sourceType: type, sourceUrl: url, title: "Majalah Fiktif " + marker, category: "Pengujian", published: String(published) }).forEach(([key, value]) => result.set(key, value))
    return result
  }
  async function account(manager: boolean, roleKey?: string) {
    const assignedRoleId = roleKey ? (await db.role.findUniqueOrThrow({ where: { key: roleKey }, select: { id: true } })).id : manager ? roleId! : undefined
    const user = await db.user.create({ data: { name: "Pengguna Majalah Fiktif", email: `mag-${randomUUID()}@example.invalid`, passwordHash: "disabled", canEditEuks: true,
      ...(assignedRoleId ? { rbacRoles: { create: { roleId: assignedRoleId } } } : {}),
    }, select: { id: true } })
    userIds.push(user.id)
    return "authjs.session-token=" + await encode({ secret, salt: "authjs.session-token", token: { sub: user.id, id: user.id }, maxAge: 600 })
  }
  async function status(response: Response, expected: number) {
    assert.equal(response.status, expected, await response.text())
  }
  try {
    let ready = false
    for (let attempt = 0; attempt < 60; attempt++) {
      ready = await fetch(base + "/login", { signal: AbortSignal.timeout(1500) }).then(response => response.ok, () => false)
      if (ready) break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.ok(ready && server.exitCode === null)
    const permissions = await db.permission.findMany({ where: { key: { in: ["euks.content.read", "euks.magazines.manage"] } }, select: { id: true } })
    assert.equal(permissions.length, 2)
    const role = await db.role.create({ data: { key: `magazine-test-${marker}`, name: "Peran Uji Majalah", permissions: { create: permissions.map(item => ({ permissionId: item.id })) } }, select: { id: true } })
    roleId = role.id
    const manager = await account(true)
    const denied = await account(false)
    const officer = await account(false, "pengurus_uks")
    const officerProfile = await fetch(base + "/api/e-uks/portal/me", { headers: { Cookie: officer, Origin: portalOrigin } })
    assert.equal(officerProfile.status, 200)
    assert.equal((await officerProfile.json()).capabilities.magazineManage, true)
    await status(await request("?manage=1", officer), 200)
    const officerMagazineId = randomUUID(); magazineIds.push(officerMagazineId)
    await status(await request("", officer, form(officerMagazineId, 0)), 200)
    const officerDelete = new FormData(); officerDelete.set("action", "delete"); officerDelete.set("id", officerMagazineId); officerDelete.set("version", "1")
    await status(await request("", officer, officerDelete), 200)
    const initial = await request()
    assert.equal(initial.status, 200)
    assert.equal(initial.headers.get("access-control-allow-origin"), portalOrigin)
    const baseline = (await initial.json()).magazines
    assert.ok(baseline.length >= 6)
    await status(await request("?manage=1"), 401)
    await status(await request("?manage=1", denied), 403)
    const admin = await request("?manage=1", manager)
    assert.equal(admin.status, 200)
    const { limits } = await admin.json()
    assert.ok(limits.pdfBytes > 0 && limits.coverBytes > 0)
    const id = randomUUID(); magazineIds.push(id)
    await status(await request("", "", form(id, 0)), 401)
    await status(await request("", denied, form(id, 0)), 403)
    await status(await request("", manager, form(id, 0), "https://attacker.invalid"), 403)
    const invalidUrl = form(id, 0, "heyzine", false, "https://heyzine.com.attacker.invalid/flip-book/ebb6b60899.html")
    await status(await request("", manager, invalidUrl), 400)
    const invalidPdf = form(id, 0, "pdf"); invalidPdf.set("pdf", new File(["<script>bad</script>"], "test.pdf"))
    await status(await request("", manager, invalidPdf), 415)
    const oversized = form(id, 0, "pdf"); oversized.set("pdf", new File([new Uint8Array(limits.pdfBytes + 1)], "large.pdf"))
    await status(await request("", manager, oversized), 413)
    const original = "%PDF-1.7\n% fictional fixture\n%%EOF\n"
    const draft = form(id, 0, "pdf")
    draft.set("pdf", new File([original], "fixture.pdf"))
    draft.set("cover", new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "cover.png"))
    await status(await request("", manager, draft), 200)
    assert.equal((await (await request()).json()).magazines.some((item: { id: string }) => item.id === id), false)
    const asset = `/${id}/asset?kind=pdf`
    await status(await request(asset), 401)
    await status(await request(asset, denied), 403)
    const preview = await request(asset, manager)
    assert.equal(preview.headers.get("content-type"), "application/pdf")
    assert.equal(await preview.text(), original)
    await status(await request("", manager, form(id, 1, "pdf", true)), 200)
    const publicPdf = await request(asset)
    assert.equal(publicPdf.status, 200)
    assert.equal(publicPdf.headers.get("cache-control"), "private, no-store")
    assert.match(publicPdf.headers.get("content-disposition") ?? "", /^inline;/)
    assert.equal(publicPdf.headers.get("x-content-type-options"), "nosniff")
    assert.equal(await publicPdf.text(), original)
    assert.equal((await request(`/${id}/asset?kind=cover`)).headers.get("content-type"), "image/png")
    const publicList = (await (await request()).json()).magazines
    assert.equal(publicList.some((item: { id: string }) => item.id === id), true)
    assert.equal(JSON.stringify(publicList).includes("fictional fixture"), false)
    await status(await request("", manager, form(id, 1, "pdf", true)), 409)
    const racing = await Promise.all([request("", manager, form(id, 2, "pdf", true)), request("", manager, form(id, 2, "pdf", true))])
    assert.deepEqual(racing.map(response => response.status).sort(), [200, 409])
    const drive = form(id, 3, "drive", true, "https://drive.google.com/file/d/fictional_file_id/view?resourcekey=0-test")
    await status(await request("", manager, drive), 200)
    const saved = await db.euksMagazine.findUniqueOrThrow({ where: { id } })
    assert.equal(saved.sourceUrl, "https://drive.google.com/file/d/fictional_file_id/preview?resourcekey=0-test")
    assert.equal(saved.pdf, null)
    await status(await request(asset), 404)
    const deletion = new FormData(); deletion.set("action", "delete"); deletion.set("id", id); deletion.set("version", "4")
    await status(await request("", manager, deletion), 200)
    await status(await request(`/${id}/asset?kind=cover`), 404)
    assert.equal((await db.euksMagazine.findUniqueOrThrow({ where: { id } })).deleted, true)
    const overridden = await db.euksMagazine.findMany({ where: { id: { in: builtinMagazines.map(item => item.id) } }, select: { id: true } })
    const builtin = builtinMagazines.find(item => !overridden.some(row => row.id === item.id))!
    assert.ok(builtin)
    magazineIds.push(builtin.id)
    const hide = form(builtin.id, 0, "heyzine", false, builtin.sourceUrl!)
    await status(await request("", manager, hide), 200)
    assert.equal((await (await request()).json()).magazines.some((item: { id: string }) => item.id === builtin.id), false)
    const permission = await db.permission.findUniqueOrThrow({ where: { key: "euks.magazines.manage" } })
    await db.rolePermission.deleteMany({ where: { roleId, permissionId: permission.id } })
    await status(await request("?manage=1", manager), 403)
    await status(await request("", manager, form(randomUUID(), 0)), 403)
    await db.user.update({ where: { id: userIds[0] }, data: { active: false } })
    await status(await request("?manage=1", manager), 401)
    assert.ok(await db.auditLog.count({ where: { actorId: { in: userIds }, entity: "EuksMagazine" } }) >= 6)
  } finally {
    if (server.pid) {
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" })
      else server.kill("SIGTERM")
    }
    try {
      await db.euksMagazine.deleteMany({ where: { id: { in: magazineIds } } })
      await db.auditLog.deleteMany({ where: { actorId: { in: userIds }, entity: "EuksMagazine" } })
      await db.user.deleteMany({ where: { id: { in: userIds } } })
      if (roleId) await db.role.delete({ where: { id: roleId } })
    } finally { await db.$disconnect() }
  }
})
