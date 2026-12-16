import "dotenv/config"
import { strict as assert } from "node:assert"
import { randomUUID } from "node:crypto"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import sharp from "sharp"
import webPush from "web-push"
import { PrismaPg } from "@prisma/adapter-pg"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "../app/generated/prisma/client"
import { databaseSchema } from "../lib/database-config"
import { LEGACY_BACKFILL_KEY } from "../lib/rbac-legacy"
import { deliverCounselingPush } from "../lib/server-counseling-push"

test(
  "private chat HTTP: anonymity, modes, edits/history, hiding, protected attachments, withdrawal, unread and guardian isolation",
  { skip: process.env.SISMEPDA_DB_ROLE !== "local", timeout: 180000 },
  async () => {
    const url = new URL(process.env.DATABASE_URL!)
    assert.equal(url.pathname, "/sismepda_dev")
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    const baseline = new PrismaClient({
      adapter: new PrismaPg(
        { connectionString: url.toString() },
        { schema: databaseSchema(url.toString()) },
      ),
    })
    const schema = "chat_http_" + randomUUID().replaceAll("-", "")
    assert.match(schema, /^chat_http_[a-f0-9]{32}$/)
    await baseline.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
    url.searchParams.set("schema", schema)
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url.toString() }, { schema }),
    })
    const base = "http://localhost:3051",
      portal = "https://sipintar.smpn2blitar.sch.id",
      secret = randomUUID() + randomUUID()
    const vapid = { ...webPush.generateVAPIDKeys(), subject: portal }
    let server: ReturnType<typeof spawn> | undefined
    try {
      const migrate = spawnSync(
        process.execPath,
        ["node_modules/prisma/build/index.js", "migrate", "deploy"],
        {
          env: { ...process.env, DATABASE_URL: url.toString() },
          encoding: "utf8",
          timeout: 90000,
        },
      )
      assert.equal(migrate.status, 0, "disposable migration must succeed")
      await db.rbacMigration.create({
        data: { key: LEGACY_BACKFILL_KEY, status: "COMPLETED" },
      })
      assert.equal(
        await db.rolePermission.count({
          where: { permission: { key: "euks.counseling.history" } },
        }),
        0,
        "history is NOT granted by migration",
      )
      const role = async (key: string) =>
        db.role.upsert({
          where: { key },
          create: { key, name: key },
          update: {},
        })
      const counselorRole = await role("tim_konseling"),
        guardianRole = await role("wali_murid"),
        adminRole = await role("system_admin")
      const manage = await db.permission.findUniqueOrThrow({
        where: { key: "euks.counseling.manage" },
      })
      await db.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: counselorRole.id,
            permissionId: manage.id,
          },
        },
        create: { roleId: counselorRole.id, permissionId: manage.id },
        update: {},
      })
      const account = async (name: string, roles: string[] = []) => {
        const user = await db.user.create({
          data: {
            name,
            passwordHash: "fictional-unusable",
            email: randomUUID() + "@example.invalid",
            rbacRoles: { create: roles.map((roleId) => ({ roleId })) },
          },
        })
        return {
          id: user.id,
          cookie:
            "authjs.session-token=" +
            (await encode({
              secret,
              salt: "authjs.session-token",
              token: { id: user.id, sub: user.id },
              maxAge: 1200,
            })),
        }
      }
      const a = await account("Siswa Fiktif A"),
        b = await account("Siswa Fiktif B"),
        bk = await account("BK Fiktif", [counselorRole.id]),
        bk2 = await account("BK Kedua Fiktif", [counselorRole.id]),
        admin = await account("Admin Fiktif", [adminRole.id]),
        guardian = await account("Wali Fiktif", [
          guardianRole.id,
          adminRole.id,
          counselorRole.id,
        ]),
        guardian2 = await account("Wali Fiktif Kedua", [guardianRole.id])
      const cls = await db.schoolClass.create({
        data: { name: "Kelas Fiktif", grade: "VII" },
      })
      const child = await db.student.create({
          data: {
            name: "Anak Fiktif A",
            nis: "fiktif-child-a",
            classId: cls.id,
          },
        }),
        child2 = await db.student.create({
          data: {
            name: "Anak Fiktif B",
            nis: "fiktif-child-b",
            classId: cls.id,
          },
        })
      await db.studentGuardianAccount.createMany({
        data: [
          { userId: guardian.id, studentId: child.id },
          { userId: guardian2.id, studentId: child2.id },
        ],
      })
      await assert.rejects(() =>
        db.studentGuardianAccount.create({
          data: { userId: a.id, studentId: child.id },
        }),
      )
      await db.euksVisit.createMany({
        data: [
          {
            studentId: child.id,
            occurredAt: new Date("2026-12-01"),
            complaint: "Uji anak A",
            treatment: "Uji",
          },
          {
            studentId: child2.id,
            occurredAt: new Date("2026-12-01"),
            complaint: "Uji anak B",
            treatment: "Uji",
          },
        ],
      })
      // Exercise the actual migration backfill against pre-existing legacy message records.
      await db.$executeRawUnsafe(
        `ALTER TABLE "${schema}"."CounselingMessage" DISABLE TRIGGER "CounselingMessage_legacy_conversation"`,
      )
      await db.counselingMessage.create({
        data: {
          participantId: a.id,
          authorId: a.id,
          requestId: randomUUID(),
          fromSender: true,
          body: "Legacy fiktif",
        },
      })
      const migration = readFileSync(
        "prisma/migrations/20261210010000_counseling_private_chat/migration.sql",
        "utf8",
      )
      const backfill = migration.slice(
        migration.indexOf("-- A legacy"),
        migration.indexOf("-- No prior counselor"),
      )
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`)
        for (const statement of backfill
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean))
          await tx.$executeRawUnsafe(statement)
      })
      assert.equal(
        await db.counselingMessage.count({
          where: { conversationId: { not: null } },
        }),
        1,
      )
      await db.$executeRawUnsafe(
        `ALTER TABLE "${schema}"."CounselingMessage" ENABLE TRIGGER "CounselingMessage_legacy_conversation"`,
      )
      const bridged = await db.counselingMessage.create({
        data: {
          participantId: a.id,
          authorId: a.id,
          requestId: randomUUID(),
          fromSender: true,
          body: "Legacy bridge fiktif",
        },
      })
      assert.ok(
        bridged.conversationId,
        "old in-flight writers must still be attached to a conversation",
      )
      const legacyAnon = await db.anonymousCounselingThread.create({
        data: { ownerId: b.id },
      })
      const bridgedAnon = await db.anonymousCounselingMessage.create({
        data: {
          participantId: legacyAnon.id,
          authorId: b.id,
          requestId: randomUUID(),
          fromSender: true,
          body: "Legacy anonymous bridge fiktif",
        },
      })
      assert.ok(bridgedAnon.conversationId)

      server = spawn(
        process.execPath,
        ["node_modules/next/dist/bin/next", "start", "--port", "3051"],
        {
          stdio: "ignore",
          env: {
            ...process.env,
            DATABASE_URL: url.toString(),
            AUTH_SECRET: secret,
            AUTH_URL: base,
            NEXTAUTH_URL: base,
            AUTH_TRUST_HOST: "true",
            SIPINTAR_PUSH_PUBLIC_KEY: vapid.publicKey,
            SIPINTAR_PUSH_PRIVATE_KEY: vapid.privateKey,
            SIPINTAR_PUSH_WORKER: "0",
          },
        },
      )
      let ready = false
      for (let i = 0; i < 80; i++) {
        try {
          if (
            (
              await fetch(base + "/login", {
                signal: AbortSignal.timeout(1000),
              })
            ).ok
          ) {
            ready = true
            break
          }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      assert.ok(ready)
      const call = async (
        cookie: string,
        status: number,
        query = "?view=threads",
        body?: unknown,
        path = "/api/e-uks/portal/counseling/chat",
        origin = portal,
      ) => {
        const r = await fetch(base + path + query, {
          method: body ? "POST" : "GET",
          headers: {
            Cookie: cookie,
            Origin: origin,
            ...(body instanceof FormData
              ? {}
              : { "Content-Type": "application/json" }),
          },
          body:
            body instanceof FormData
              ? body
              : body
                ? JSON.stringify(body)
                : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(15000),
        })
        assert.equal(r.status, status, `${path}${query} expected ${status}`)
        assert.ok(r.headers.get("cache-control")?.includes("no-store"))
        return r.json()
      }
      const start = async (cookie: string, anonymous: boolean) =>
        (
          await call(cookie, 200, "", {
            action: "start",
            anonymous,
            requestId: randomUUID(),
          })
        ).id as string
      const send = async (
        cookie: string,
        conversationId: string,
        body: string,
        requestId = randomUUID(),
      ) =>
        call(cookie, 200, "", {
          action: "send",
          conversationId,
          body,
          requestId,
        })
      const messages = async (cookie: string, id: string) =>
        (await call(cookie, 200, "?view=messages&conversationId=" + id))
          .messages
      await call("", 401)
      await call(guardian.cookie, 403)
      await call(admin.cookie, 403, "?view=threads&staff=1")
      for (const mode of ["", "?mode=unread", "?mode=reply", "?mode=anonymous"])
        await call(
          guardian.cookie,
          403,
          mode,
          undefined,
          "/api/e-uks/portal/counseling",
        )
      const anon = await start(a.cookie, true),
        named = await start(a.cookie, false),
        anonNew = await start(a.cookie, true)
      assert.notEqual(anon, anonNew)
      await send(a.cookie, anon, "Cerita anonim fiktif")
      await send(a.cookie, named, "Cerita identitas fiktif")
      await call(b.cookie, 404, "?view=messages&conversationId=" + anon)
      await call(
        a.cookie,
        400,
        "?view=messages&conversationId=" + anon + "&ownerId=" + b.id,
      )
      const threads = await call(bk.cookie, 200, "?view=threads&staff=1")
      const anonymous = threads.threads.find(
        (t: { id: string }) => t.id === anon,
      )
      assert.match(anonymous.name, /^Anonim/)
      assert.equal(anonymous.className, null)
      assert.ok(!JSON.stringify(anonymous).includes(a.id))
      assert.ok(!JSON.stringify(anonymous).includes("Siswa Fiktif A"))
      assert.equal(
        (
          await call(bk.cookie, 200, "", {
            action: "search",
            staff: true,
            filter: "all",
            query: "Siswa Fiktif A",
          })
        ).threads.some((t: { id: string }) => t.id === anon),
        false,
      )
      const msg = (await messages(a.cookie, anon))[0]
      assert.equal(msg.read, false)
      assert.equal(anonymous.participant, false)
      await call(bk2.cookie, 200, "", {
        action: "read", conversationId: anon, through: msg.id,
      })
      assert.equal((await messages(a.cookie, anon))[0].read, true)
      assert.equal((await call(bk.cookie, 200, "?view=threads&staff=1")).threads.find((t: { id: string }) => t.id === anon).unread, 0)

      // A real authenticated stream sees DB writes from any server/native path.
      // It carries only a refresh marker; data still comes from authorized APIs.
      const watch = async (cookie: string) => {
        const controller = new AbortController()
        const response = await fetch(base + "/api/e-uks/portal/counseling/events", {
          headers: { Cookie: cookie, Origin: portal },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        })
        assert.equal(response.status, 200)
        assert.equal(response.headers.get("content-type"), "text/event-stream")
        assert.ok(response.headers.get("cache-control")?.includes("no-store"))
        assert.equal(response.headers.get("access-control-allow-origin"), portal)
        const reader = response.body!.getReader()
        let buffer = ""
        const next = async () => {
          while (true) {
            const boundary = buffer.indexOf("\n\n")
            if (boundary >= 0) {
              const event = buffer.slice(0, boundary)
              buffer = buffer.slice(boundary + 2)
              if (event.includes("event: refresh")) {
                assert.match(event, /data: \{\}/)
                assert.ok(!event.includes(a.id) && !event.includes("fiktif"))
                return
              }
              continue
            }
            const chunk = await reader.read()
            assert.equal(chunk.done, false)
            buffer += new TextDecoder().decode(chunk.value)
          }
        }
        await next()
        return { next, close: () => { controller.abort(); return reader.cancel().catch(() => {}) } }
      }
      for (const [cookie, status] of [["", 401], [guardian.cookie, 403]] as const)
        await call(cookie, status, "", undefined, "/api/e-uks/portal/counseling/events")
      const ownerStream = await watch(a.cookie)
      const teamStream = await watch(bk.cookie)
      try {
        await send(bk.cookie, named, "Balasan realtime fiktif")
        await ownerStream.next()
        const latest = (await messages(a.cookie, named)).at(-1)
        assert.equal(latest.read, false)
        assert.equal((await call(a.cookie, 200)).threads.find((t: { id: string }) => t.id === named).unread, 1)
        // Consume the send event before waiting for the read-state event.
        await teamStream.next()
        await call(a.cookie, 200, "", { action: "read", conversationId: named, through: latest.id })
        await teamStream.next()
        assert.equal((await messages(bk.cookie, named)).at(-1).read, true)
      } finally {
        await Promise.all([ownerStream.close(), teamStream.close()])
      }
      const self = await start(bk.cookie, false)
      await send(bk.cookie, self, "Petugas sebagai peserta fiktif")
      const selfThread = (await call(bk.cookie, 200, "?view=threads&staff=1")).threads.find((t: { id: string }) => t.id === self)
      assert.equal(selfThread.participant, true)
      assert.equal(selfThread.unread, 0, "own outgoing messages are never unread")
      await send(bk2.cookie, self, "Balasan untuk petugas fiktif")
      assert.equal((await call(bk.cookie, 200, "?view=threads&staff=1")).threads.find((t: { id: string }) => t.id === self).unread, 1)
      await call(bk.cookie, 200, "", { action: "read", conversationId: self, through: (await messages(bk.cookie, self)).at(-1).id })
      assert.equal((await call(bk.cookie, 200, "?view=threads&staff=1")).threads.find((t: { id: string }) => t.id === self).unread, 0)
      assert.equal(msg.canEdit, true)
      assert.equal(msg.canHistory, false)
      assert.ok(!JSON.stringify(await messages(bk.cookie, anon)).includes(a.id))
      const edit = {
        action: "edit",
        conversationId: anon,
        messageId: msg.id,
        version: 1,
        body: "Cerita diperbaiki fiktif",
        requestId: randomUUID(),
      }
      await call(b.cookie, 404, "", edit)
      await call(a.cookie, 200, "", edit)
      await call(a.cookie, 200, "", edit)
      await call(a.cookie, 409, "", { ...edit, requestId: randomUUID() })
      assert.equal((await messages(a.cookie, anon))[0].edited, true)
      for (const person of [a, bk])
        await call(
          person.cookie,
          403,
          `?view=history&conversationId=${anon}&messageId=${msg.id}`,
        )
      const historyPermission = await db.permission.findUniqueOrThrow({
        where: { key: "euks.counseling.history" },
      })
      await db.rolePermission.create({
        data: { roleId: counselorRole.id, permissionId: historyPermission.id },
      })
      const history = await call(
        bk.cookie,
        200,
        `?view=history&conversationId=${anon}&messageId=${msg.id}`,
      )
      assert.deepEqual(
        history.versions.map((v: { body: string }) => v.body),
        ["Cerita anonim fiktif", "Cerita diperbaiki fiktif"],
      )
      await call(
        admin.cookie,
        404,
        `?view=history&conversationId=${anon}&messageId=${msg.id}`,
      )
      // Validate both explicit consent and protected file delivery, never trust uploaded filenames.
      const png = await sharp({
        create: { width: 4, height: 4, channels: 3, background: "#00aa88" },
      })
        .withExif({ IFD0: { Artist: "Fictional private EXIF" } })
        .png()
        .toBuffer()
      const upload = async (
        cookie: string,
        id: string,
        consent: boolean,
        bytes: Uint8Array,
        type = "image/png",
        key = randomUUID(),
        status = 200,
      ) => {
        const form = new FormData()
        form.set(
          "command",
          JSON.stringify({
            action: "send",
            conversationId: id,
            body: "",
            requestId: key,
            attachmentConsent: consent,
          }),
        )
        form.set(
          "file",
          new File([new Uint8Array(bytes)], "Siswa-Fiktif-A.png", { type }),
        )
        return call(cookie, status, "", form)
      }
      await upload(a.cookie, anon, false, png, "image/png", randomUUID(), 400)
      const uploadKey = randomUUID()
      await upload(a.cookie, anon, true, png, "image/png", uploadKey)
      await upload(a.cookie, anon, true, png, "image/png", uploadKey)
      const attached = (await messages(a.cookie, anon)).at(-1)
      assert.equal(attached.attachments.length, 1)
      const assetId = attached.attachments[0].id
      assert.equal(attached.attachments[0].name, "gambar.webp")
      const asset = async (cookie: string, id: string, status: number) => {
        const r = await fetch(
          base + "/api/e-uks/portal/counseling/attachment?id=" + id,
          { headers: { Cookie: cookie, Origin: portal }, redirect: "manual" },
        )
        assert.equal(r.status, status)
        assert.ok(r.headers.get("cache-control")?.includes("no-store"))
        return r
      }
      await asset("", assetId, 401)
      await asset(b.cookie, assetId, 404)
      await asset(admin.cookie, assetId, 404)
      const downloaded = await asset(bk.cookie, assetId, 200)
      assert.equal(downloaded.headers.get("content-type"), "image/webp")
      assert.ok(
        downloaded.headers.get("content-disposition")?.includes("attachment"),
      )
      assert.equal(
        (await sharp(Buffer.from(await downloaded.arrayBuffer())).metadata())
          .exif,
        undefined,
      )
      await upload(a.cookie, named, false, png)
      await upload(
        a.cookie,
        anon,
        true,
        new Uint8Array([1, 2, 3]),
        "image/png",
        randomUUID(),
        415,
      )
      await upload(
        a.cookie,
        anon,
        true,
        new Uint8Array(6 * 1024 * 1024),
        "image/png",
        randomUUID(),
        413,
      )
      await call(a.cookie, 200, "", {
        action: "hide",
        conversationId: anon,
        messageId: attached.id,
      })
      await call(a.cookie, 200, "", {
        action: "hide",
        conversationId: anon,
        messageId: attached.id,
      })
      assert.ok(
        !(await messages(a.cookie, anon)).some(
          (m: { id: string }) => m.id === attached.id,
        ),
      )
      await asset(a.cookie, assetId, 404)
      await asset(bk.cookie, assetId, 200)
      assert.ok(
        !(
          await call(
            a.cookie,
            200,
            "?mode=anonymous",
            undefined,
            "/api/e-uks/portal/counseling",
          )
        ).messages.some((m: { id: string }) => m.id === attached.id),
      )
      await send(bk.cookie, anon, "Balasan BK fiktif")
      const reply = (await messages(a.cookie, anon)).at(-1)
      assert.ok((await call(a.cookie, 200, "?view=unread")).count > 0)
      await call(a.cookie, 200, "", {
        action: "hide",
        conversationId: anon,
        messageId: reply.id,
      })
      assert.ok(
        !(await messages(a.cookie, anon)).some(
          (m: { id: string }) => m.id === reply.id,
        ),
      )
      assert.ok(
        (await messages(bk.cookie, anon)).some(
          (m: { id: string }) => m.id === reply.id,
        ),
      )
      await upload(bk.cookie, anon, true, png)
      const bkAttachment = (await messages(a.cookie, anon)).at(-1)
      const bkAsset = bkAttachment.attachments[0].id
      await call(bk2.cookie, 403, "", {
        action: "withdraw",
        conversationId: anon,
        messageId: bkAttachment.id,
        version: 1,
      })
      await call(bk.cookie, 200, "", {
        action: "withdraw",
        conversationId: anon,
        messageId: bkAttachment.id,
        version: 1,
      })
      assert.equal(
        (await messages(a.cookie, anon)).at(-1).body,
        "Pesan ditarik oleh guru BK",
      )
      await asset(a.cookie, bkAsset, 404)
      await send(bk.cookie, named, "Balasan identitas fiktif")
      const last = (await messages(a.cookie, named)).at(-1)
      await call(a.cookie, 200, "", {
        action: "read",
        conversationId: named,
        through: last.id,
      })
      assert.equal((await call(a.cookie, 200, "?view=unread")).count, 0)
      const collision = randomUUID()
      const concurrent = await Promise.all(
        [anon, named].map((conversationId) =>
          fetch(base + "/api/e-uks/portal/counseling/chat", {
            method: "POST",
            headers: {
              Cookie: a.cookie,
              Origin: portal,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              action: "send",
              conversationId,
              body: "Concurrent fiktif",
              requestId: collision,
            }),
          }),
        ),
      )
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409])
      assert.equal(
        (await db.counselingMessage.count({
          where: { authorId: a.id, requestId: collision },
        })) +
          (await db.anonymousCounselingMessage.count({
            where: { authorId: a.id, requestId: collision },
          })),
        1,
      )
      for (const id of [anon, named]) {
        for (const [bytes, type, expected] of [
          [Buffer.from("%PDF-1.4\n%%EOF"), "application/pdf", "dokumen.pdf"],
          [Buffer.from("Dokumen fiktif UTF-8"), "text/plain", "dokumen.txt"],
        ] as const) {
          await upload(a.cookie, id, id === anon, bytes, type)
          const item = (await messages(a.cookie, id)).at(-1).attachments[0]
          assert.equal(item.name, expected)
          const response = await asset(a.cookie, item.id, 200)
          assert.equal(response.headers.get("content-type"), type)
        }
      }
      const aliasCommand = { action: "set-alias", conversationId: anon, alias: "  Agenda fiktif  " }
      await call(a.cookie, 403, "", aliasCommand)
      await call(admin.cookie, 404, "", aliasCommand)
      await call(guardian.cookie, 403, "", aliasCommand)
      await call(bk.cookie, 400, "", { ...aliasCommand, conversationId: named })
      const aliasStream = await watch(bk2.cookie)
      try {
        await call(bk.cookie, 200, "", aliasCommand)
        await aliasStream.next()
      } finally {
        await aliasStream.close()
      }
      const staffView = await call(bk2.cookie, 200, "?view=messages&conversationId=" + anon)
      assert.equal(staffView.staffAlias, "Agenda fiktif")
      assert.equal(staffView.messages.find((m: { id: string }) => m.id === reply.id).counselorName, "BK Fiktif")
      assert.ok(staffView.messages.filter((m: { fromSender: boolean }) => m.fromSender).every(
        (m: object) => !("counselorName" in m),
      ))
      const byAlias = await call(bk2.cookie, 200, "", {
        action: "search", staff: true, filter: "anonymous", query: "agenda FIKTIF",
      })
      assert.deepEqual(byAlias.threads.map((t: { id: string }) => t.id), [anon])
      assert.equal(byAlias.threads[0].name, anonymous.name)
      assert.equal(byAlias.threads[0].staffAlias, "Agenda fiktif")
      const ownerView = await call(a.cookie, 200, "?view=messages&conversationId=" + anon)
      assert.ok(!("staffAlias" in ownerView))
      assert.ok(ownerView.messages.every((m: object) => !("counselorName" in m)))
      assert.ok((await call(a.cookie, 200)).threads.every(
        (t: object) => !("staffAlias" in t),
      ))
      await call(bk2.cookie, 200, "", { ...aliasCommand, alias: "" })
      assert.equal((await call(bk.cookie, 200, "?view=messages&conversationId=" + anon)).staffAlias, null)

      const legacyPath = "/api/e-uks/portal/counseling"
      for (const isAnonymous of [false, true]) {
        const started = { action: "start", anonymous: isAnonymous, requestId: randomUUID() }
        const id = (await call(b.cookie, 200, "", started)).id
        const legacyQuery = isAnonymous ? "?mode=anonymous" : ""
        const legacySend = { anonymous: isAnonymous, body: "Pesan fiktif dari portal lama", requestId: randomUUID() }
        await call(b.cookie, 200, "", legacySend, legacyPath)
        await upload(b.cookie, id, isAnonymous, png)
        const attachment = (await messages(b.cookie, id)).find((m: { attachments: unknown[] }) => m.attachments.length)
        const attachmentId = attachment.attachments[0].id
        const deleteMessage = { action: "delete-message", conversationId: id, messageId: attachment.id }
        assert.equal((await messages(bk.cookie, id)).find((m: { id: string }) => m.id === attachment.id).canDelete, true)
        await call(b.cookie, 403, "", deleteMessage)
        await call(bk.cookie, 404, "", { ...deleteMessage, conversationId: anon })
        await call(bk2.cookie, 200, "", deleteMessage)
        await call(bk.cookie, 200, "", deleteMessage)
        for (const account of [b, bk]) {
          await asset(account.cookie, attachmentId, 404)
          await call(account.cookie, 404, "?view=messages&conversationId=" + id + "&before=" + attachment.id)
        }
        await call(bk.cookie, 404, "?view=history&conversationId=" + id + "&messageId=" + attachment.id)
        assert.ok(!(await call(b.cookie, 200, legacyQuery, undefined, legacyPath)).messages.some(
          (m: { id: string }) => m.id === attachment.id,
        ))
        const replyUploadKey = randomUUID()
        await upload(bk2.cookie, id, isAnonymous, png, "image/png", replyUploadKey)
        const teamReply = (await messages(b.cookie, id)).at(-1)
        assert.equal((await messages(bk.cookie, id)).at(-1).counselorName, "BK Kedua Fiktif")
        assert.ok(!("counselorName" in teamReply))
        await call(bk.cookie, 404, "", { ...deleteMessage, messageId: teamReply.id })
        const unreadBefore = (await call(b.cookie, 200, "?view=unread")).count
        const deleteConversation = { action: "delete-conversation", conversationId: id }
        await call(b.cookie, 403, "", deleteConversation)
        await call(bk.cookie, 200, "", deleteConversation)
        await call(bk2.cookie, 200, "", deleteConversation)
        await call(b.cookie, 404, "", started)
        await call(b.cookie, 404, "?view=messages&conversationId=" + id)
        await call(bk.cookie, 404, "?view=messages&conversationId=" + id)
        for (const account of [b, bk]) await asset(account.cookie, teamReply.attachments[0].id, 404)
        assert.equal((await call(b.cookie, 200, "?view=unread")).count, unreadBefore - 1)
        for (const [account, query] of [[b, "?view=threads"], [bk, "?view=threads&staff=1"]] as const)
          assert.ok(!(await call(account.cookie, 200, query)).threads.some((t: { id: string }) => t.id === id))
        await call(b.cookie, 200, "", legacySend, legacyPath)
        const legacyAfter = await call(b.cookie, 200, legacyQuery, undefined, legacyPath)
        assert.ok(!legacyAfter.messages.some((m: { body: string }) => m.body === legacySend.body))
        assert.ok(!legacyAfter.messages.some((m: { id: string }) => m.id === teamReply.id))
        await call(b.cookie, 200, "", { ...legacySend, requestId: randomUUID() }, legacyPath)
        assert.ok((await call(b.cookie, 200, legacyQuery, undefined, legacyPath)).messages.some(
          (m: { body: string }) => m.body === legacySend.body,
        ))
      }
      const guardianHealth = await call(
        guardian.cookie,
        200,
        "?section=visits",
        undefined,
        "/api/e-uks/portal/guardian",
      )
      assert.equal(guardianHealth.child.name, "Anak Fiktif A")
      assert.deepEqual(
        guardianHealth.visits.map((v: { complaint: string }) => v.complaint),
        ["Uji anak A"],
      )
      await call(
        guardian.cookie,
        400,
        "?section=visits&studentId=" + child2.id,
        undefined,
        "/api/e-uks/portal/guardian",
      )
      await call(
        guardian.cookie,
        403,
        "?section=visits",
        undefined,
        "/api/e-uks/portal/student",
      )
      await call(
        guardian.cookie,
        403,
        "?section=visits",
        undefined,
        "/api/e-uks/portal/self",
      )
      await call(
        a.cookie,
        403,
        "",
        {
          action: "send",
          conversationId: anon,
          body: "origin fiktif",
          requestId: randomUUID(),
        },
        undefined,
        "https://evil.invalid",
      )
      if (process.env.SIPINTAR_CHAT_BROWSER_CHECK) {
        const check = spawnSync(
          process.execPath,
          [process.env.SIPINTAR_CHAT_BROWSER_CHECK],
          {
            input: JSON.stringify({
              base,
              student: a.cookie,
              counselor: bk.cookie,
              guardian: guardian.cookie,
            }),
            encoding: "utf8",
            timeout: 120000,
            windowsHide: true,
          },
        )
        assert.equal(check.status, 0, "native browser check: " + check.stderr)
        assert.ok(check.stdout.includes("NATIVE_CHAT="))
      }
      await db.userRole.delete({
        where: { userId_roleId: { userId: bk.id, roleId: counselorRole.id } },
      })
      await call(bk.cookie, 404, "?view=messages&conversationId=" + anon)
      await asset(bk.cookie, assetId, 404)

      const pushPath = "/api/e-uks/portal/counseling/push"
      const push = (cookie: string, status: number, command?: unknown) =>
        call(cookie, status, "", command, pushPath)
      const endpoint = "https://fcm.googleapis.com/fcm/send/" + randomUUID()
      const auth = Buffer.alloc(16, 11).toString("base64url")
      const registration = { action: "register", endpoint, auth }
      await push("", 401)
      await push(a.cookie, 403, registration)
      await push(admin.cookie, 403, registration)
      await push(guardian.cookie, 403, registration)
      await push(bk.cookie, 403, registration)
      await push(bk2.cookie, 400, { ...registration, endpoint: "https://127.0.0.1/private" })
      assert.deepEqual(await push(bk2.cookie, 200), { publicKey: vapid.publicKey })
      assert.deepEqual(await push(bk2.cookie, 200, registration), { active: true })
      const pushAccount = await account("Petugas push kedua fiktif", [counselorRole.id])
      await push(pushAccount.cookie, 409, { ...registration, auth: Buffer.alloc(16, 12).toString("base64url") })
      assert.deepEqual(await push(pushAccount.cookie, 200, { ...registration, action: "status" }), { active: false })
      const secondEndpoint = "https://updates.push.services.mozilla.com/wpush/v2/" + randomUUID()
      await push(pushAccount.cookie, 200, { ...registration, endpoint: secondEndpoint })

      const pushThread = await start(b.cookie, true)
      await send(bk2.cookie, pushThread, "Balasan petugas tanpa push")
      const delivery: string[] = []
      const dispatch = () => deliverCounselingPush(vapid, {
        db,
        readiness: async () => ({ state: "ready", reason: "backfill-completed" }),
        send: async (subscription, payload, options) => {
          assert.equal(payload, null)
          assert.equal(options?.topic, "sipintar-message")
          delivery.push(subscription.endpoint)
          return { statusCode: 201, headers: {}, body: "" }
        },
      })
      await dispatch()
      assert.deepEqual(delivery, [])
      const pushRequest = randomUUID()
      await send(b.cookie, pushThread, "Pesan baru fiktif", pushRequest)
      await send(b.cookie, pushThread, "Pesan baru fiktif", pushRequest)
      assert.equal((await db.counselingPushSubscription.findUniqueOrThrow({ where: { endpoint } })).generation, 1)
      await db.userRole.delete({
        where: { userId_roleId: { userId: pushAccount.id, roleId: counselorRole.id } },
      })
      await Promise.all([dispatch(), dispatch()])
      assert.deepEqual(delivery, [endpoint])
      assert.equal(await db.counselingPushSubscription.count({ where: { endpoint: secondEndpoint } }), 0)
      await push(bk2.cookie, 200, { ...registration, action: "remove" })
      await send(b.cookie, pushThread, "Pesan fiktif setelah pencabutan")
      await dispatch()
      assert.deepEqual(delivery, [endpoint])

      await db.user.update({ where: { id: a.id }, data: { active: false } })
      await call(a.cookie, 401)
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
      await baseline.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`)
      await baseline.$disconnect()
    }
  },
)
