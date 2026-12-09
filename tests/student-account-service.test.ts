import assert from "node:assert/strict"
import test from "node:test"
import { provisionStudentAccount, type StudentAccountStore } from "../lib/student-account-service"

function fixture() {
  const events: string[] = []
  const created: Record<string, unknown>[] = []
  const audits: Record<string, unknown>[] = []
  const store: StudentAccountStore = {
    async findStudent() { events.push("student"); return { id: "s1", name: "Siswi", active: true, gender: "PEREMPUAN", nis: "001234", account: null } },
    async findEmail() { events.push("email"); return null },
    async findLegacyLogin() { events.push("legacy-login"); return null },
    async findStudentRole() { events.push("role"); return { id: "r1", key: "siswa", isProtected: false, permissionKeys: ["euks.menstruation.read.own", "euks.menstruation.create.own", "euks.menstruation.update.own"] } },
    async createAccount(input) { events.push("create"); created.push(input); return { id: "u1", name: input.name, email: input.email, active: true, studentId: input.studentId } },
    async audit(input) { events.push("audit"); audits.push(input) },
  }
  return { store, events, created, audits }
}

test("creates only a new linked non-teacher account with canonical siswa role and safe audit", async () => {
  const f = fixture()
  const result = await provisionStudentAccount({ studentId: "s1", email: "siswi@example.org", password: "chosen-passphrase" }, "actor", f.store, async (password) => { assert.equal(password, "chosen-passphrase"); return "bcrypt-hash" })
  assert.deepEqual(result, { id: "u1", name: "Siswi", email: "siswi@example.org", active: true, studentId: "s1" })
  assert.deepEqual(f.created, [{ name: "Siswi", email: "siswi@example.org", passwordHash: "bcrypt-hash", studentId: "s1", roleId: "r1", active: true, isTeacher: false, workbookSupervised: false, nip: null }])
  assert.deepEqual(f.events, ["student", "email", "legacy-login", "role", "create", "audit"])
  assert.equal(JSON.stringify(f.audits).includes("bcrypt-hash"), false)
  assert.equal(JSON.stringify(f.audits).includes("chosen-passphrase"), false)
  assert.equal(JSON.stringify(result).includes("password"), false)
})

test("uses the linked NIS when email is empty and rejects a login collision", async () => {
  const f = fixture()
  f.store.findStudent = async () => ({ id: "s1", name: "Siswa Uji", active: true, gender: null, nis: "001234", account: null })
  const input = { studentId: "s1", password: "chosen-passphrase" }
  f.store.findLegacyLogin = async (nis) => {
    assert.equal(nis, "001234")
    return { id: "existing-teacher" }
  }
  await assert.rejects(provisionStudentAccount(input, "actor", f.store, async () => assert.fail("must not hash")), { status: 409 })
  f.store.findLegacyLogin = async () => null
  const account = await provisionStudentAccount(input, "actor", f.store, async () => "test-hash")
  assert.equal(account.email, null)
  assert.equal(f.created[0].nip, null)
})

for (const permissionKeys of [ ["students.read.all"], ["euks.menstruation.read.own", "accounts.credentials.manage"], ["euks.menstruation.read.own", "euks.menstruation.create.own", "euks.menstruation.update.own", "euks.visits.read"]]) {
  test(`rejects contaminated siswa role: ${permissionKeys.join(",")}`, async () => {
    const f = fixture()
    f.store.findStudentRole = async () => ({ id: "r1", key: "siswa", isProtected: false, permissionKeys })
    await assert.rejects(provisionStudentAccount({ studentId: "s1", email: "a@example.org", password: "chosen-passphrase" }, "actor", f.store, async () => { assert.fail("must not hash"); }), { status: 503 })
    assert.equal(f.created.length, 0)
  })
}

for (const kind of ["missing", "inactive", "linked", "email"] as const) {
  test(`rejects ${kind} target without a write or password hash`, async () => {
    const f = fixture()
    f.store.findStudent = async () => kind === "missing" ? null : ({ id: "s1", name: "Siswi", active: kind !== "inactive", gender: "PEREMPUAN", account: kind === "linked" ? { id: "existing" } : null })
    if (kind === "email") f.store.findEmail = async () => ({ id: "teacher-existing" })
    await assert.rejects(provisionStudentAccount({ studentId: "s1", email: "a@example.org", password: "chosen-passphrase" }, "actor", f.store, async () => { assert.fail("must not hash"); }), { status: kind === "linked" || kind === "email" ? 409 : 404 })
    assert.equal(f.created.length, 0)
    assert.equal(f.audits.length, 0)
  })
}

test("provisions accounts for all active students regardless of gender", async () => {
  for (const gender of ["LAKI_LAKI", null]) {
    const { store } = fixture()
    store.findStudentRole = async () => ({ id: "r1", key: "siswa", isProtected: false, permissionKeys: [] })
    store.findStudent = async () => ({ id: "s1", name: "Siswa", active: true, gender, nis: "001234", account: null })
    const account = await provisionStudentAccount({ studentId: "s1", email: "siswa@example.org", password: "chosen-passphrase" }, "actor", store, async () => "bcrypt-hash")
    assert.equal(account.studentId, "s1")
  }
})

test("contact email cannot replace a missing NIS for a student account", async () => {
  const f = fixture()
  f.store.findStudent = async () => ({ id: "s1", name: "Siswa Fiktif", active: true, gender: null, nis: null, account: null })
  await assert.rejects(provisionStudentAccount({ studentId: "s1", email: "contact@example.invalid", password: "chosen-passphrase" }, "actor", f.store, async () => assert.fail("must not hash")), { status: 400 })
})
