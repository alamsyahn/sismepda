/** Explicit operator command; never invoked by install, startup, migration, or deployment. */
import fs from "node:fs"
import crypto from "node:crypto"
import { createRequire } from "node:module"
const dependencies = createRequire(process.cwd() + "/package.json")
const { Client } = dependencies("pg")
const { hash } = dependencies("bcryptjs")
const args = process.argv.slice(2)
const option = name => args[args.indexOf(name) + 1]
const apply = args.includes("--apply")
const expected = Number(option("--expected-active"))
const production = args.includes("--production")
const data = fs.readFileSync(option("--plan"))
const digest = crypto.createHash("sha256").update(data).digest("hex")
if (digest !== option("--sha256") || !Number.isInteger(expected) || expected < 1) throw Error("Invalid plan manifest")
const plan = JSON.parse(data)
if (!Array.isArray(plan) || plan.length !== expected || new Set(plan.map(r => r.id)).size !== expected || new Set(plan.map(r => r.nis)).size !== expected) throw Error("Invalid plan inventory")
for (const row of plan) if (!/^\d+$/.test(row.nis) || !/^\d{4}-\d{2}-\d{2}$/.test(row.birthDate) || Number.isNaN(Date.parse(row.birthDate))) throw Error("Invalid student source data")
const passwordFor = date => date.slice(8, 10) + date.slice(5, 7) + date.slice(2, 4)
if (passwordFor("2013-06-05") !== "050613" || passwordFor("2012-01-09") !== "090112") throw Error("Invalid date codec")
const db = new Client({ connectionString: process.env.DATABASE_URL, application_name: "student-account-operator" })
const required = ["euks.menstruation.read.own", "euks.menstruation.create.own", "euks.menstruation.update.own"]
let stage = "connect"
async function inspect(lock = false) {
  const result = await db.query(`SELECT s.id,s.nis,to_char(s."birthDate",'YYYY-MM-DD') AS dob,u.id AS "accountId",u."isTeacher",u.active AS "accountActive",u."passwordHash",ARRAY(SELECT r.key FROM "UserRole" ur JOIN "RbacRole" r ON r.id=ur."roleId" WHERE ur."userId"=u.id) AS roles FROM "Student" s LEFT JOIN "User" u ON u."studentId"=s.id WHERE s.active ORDER BY s.id${lock ? ' FOR UPDATE OF s' : ''}`)
  if (result.rows.length !== expected) throw Error("Active student population changed")
  const source = new Map(plan.map(r => [r.id, r]))
  for (const row of result.rows) {
    const item = source.get(row.id)
    if (!item || row.nis !== item.nis || row.dob !== item.birthDate || row.accountId !== item.accountId || row.isTeacher || row.roles.some(key => key !== "siswa")) throw Error("Student binding or source changed")
  }
  const identifiers = plan.map(r => r.nis)
  const collisions = await db.query('SELECT count(*)::int AS n FROM "User" WHERE "studentId" IS NULL AND (nip=ANY($1::text[]) OR lower(email)=ANY($1::text[]))', [identifiers])
  if (collisions.rows[0].n) throw Error("NIS collides with staff login")
  return result.rows
}
async function main() {
  await db.connect()
  const database = (await db.query("SELECT current_database() AS name")).rows[0].name
  if (production ? database !== "sismepda" || process.env.SISMEPDA_ACCOUNT_PROVISION !== "1" : database !== "selaras_test") throw Error("Target identity rejected")
  const schema = new URL(process.env.DATABASE_URL).searchParams.get("schema") ?? "public"
  if (production ? schema !== "public" : !/^student_accounts_[a-f0-9]+$/.test(schema)) throw Error("Target schema rejected")
  await db.query(`SET search_path TO "${schema}"`)
  stage = "preflight"
  await db.query("BEGIN READ ONLY")
  const before = await inspect()
  const role = (await db.query('SELECT id,"isProtected" FROM "RbacRole" WHERE key=\'siswa\'')).rows[0]
  const permissions = (await db.query('SELECT id,key FROM "Permission" WHERE key=ANY($1::text[])',[required])).rows
  const actor = (await db.query('SELECT u.id FROM "User" u JOIN "UserRole" ur ON ur."userId"=u.id JOIN "RbacRole" r ON r.id=ur."roleId" WHERE u.active AND u."studentId" IS NULL AND r.key=\'system_admin\' ORDER BY u.id LIMIT 1')).rows[0]
  if (!role || role.isProtected || permissions.length !== required.length || !actor) throw Error("Account role or audit actor is not configured")
  await db.query("COMMIT")
  console.log(JSON.stringify({ stage, apply, active: expected, create: before.filter(r => !r.accountId).length, update: before.filter(r => r.accountId).length, sourceSha256: digest }))
  if (!apply) return
  stage = "hashing"
  const hashes = new Map()
  for (const row of plan) hashes.set(row.id, await hash(passwordFor(row.birthDate),12))
  stage = "transaction"
  await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE")
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('student-account-provision',0))")
  await inspect(true)
  await db.query('SELECT id FROM "RbacRole" WHERE id=$1 FOR UPDATE',[role.id])
  await db.query('DELETE FROM "RolePermission" WHERE "roleId"=$1',[role.id])
  for (const permission of permissions) await db.query('INSERT INTO "RolePermission"("roleId","permissionId","createdAt") VALUES ($1,$2,NOW())',[role.id,permission.id])
  for (const row of plan) {
    let accountId = row.accountId
    if (accountId) await db.query('UPDATE "User" SET "passwordHash"=$2,active=true,"updatedAt"=NOW() WHERE id=$1 AND "studentId"=$3 AND NOT "isTeacher"',[accountId,hashes.get(row.id),row.id])
    else {
      accountId = crypto.randomUUID()
      await db.query('INSERT INTO "User"(id,name,"studentId","passwordHash",active,"isTeacher","workbookSupervised","createdAt","updatedAt") SELECT $1,name,id,$2,true,false,false,NOW(),NOW() FROM "Student" WHERE id=$3 AND active',[accountId,hashes.get(row.id),row.id])
    }
    await db.query('INSERT INTO "UserRole"("userId","roleId","createdAt") VALUES ($1,$2,NOW()) ON CONFLICT DO NOTHING',[accountId,role.id])
    await db.query('INSERT INTO "AuditLog"(id,"actorId",action,entity,"entityId","targetUserId",summary,"createdAt") VALUES ($1,$2,$3,\'UserAuthority\',$4,$4,\'Akun pribadi siswa disiapkan oleh operator terotorisasi.\',NOW())',[crypto.randomUUID(),actor.id,row.accountId ? "RBAC_ACCOUNT_CREDENTIALS_UPDATED" : "RBAC_ACCOUNT_CREATED",accountId])
  }
  const verified = (await db.query('SELECT s.id,u."passwordHash",u.active,u."isTeacher",ARRAY(SELECT r.key FROM "UserRole" ur JOIN "RbacRole" r ON r.id=ur."roleId" WHERE ur."userId"=u.id) AS roles FROM "Student" s LEFT JOIN "User" u ON u."studentId"=s.id WHERE s.active')).rows
  if (verified.length !== expected || verified.some(r => !r.active || r.isTeacher || r.passwordHash !== hashes.get(r.id) || r.roles.length !== 1 || r.roles[0] !== "siswa")) throw Error("Final account verification failed")
  await db.query("COMMIT")
  stage = "complete"
  console.log(JSON.stringify({ stage, active: expected, verified: verified.length, created: before.filter(r => !r.accountId).length, updated: before.filter(r => r.accountId).length, login: "NIS", initialPasswordFormat: "DDMMYY" }))
}
main().catch(async () => { await db.query("ROLLBACK").catch(()=>{}); console.error(JSON.stringify({ stage, error: "Provisioning stopped; no partial account batch committed." })); process.exitCode=1 }).finally(()=>db.end())
