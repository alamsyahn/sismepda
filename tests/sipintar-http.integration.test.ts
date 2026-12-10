import "dotenv/config"
import {strict as assert} from "node:assert"
import {test} from "node:test"
import {spawn,spawnSync} from "node:child_process"
import {randomUUID} from "node:crypto"
import {setTimeout} from "node:timers/promises"
import {PrismaPg} from "@prisma/adapter-pg"
import {encode} from "next-auth/jwt"
import {PrismaClient} from "../app/generated/prisma/client"
import {databaseSchema} from "../lib/database-config"
import {qrHash,shortStudentQr} from "../lib/student-qr-code"

test("SIPINTAR own data: account binding, QR compatibility, isolation, inactive denial",{
 skip:process.env.SISMEPDA_DB_ROLE!=="local",timeout:120000,
},async()=>{
 const url=process.env.DATABASE_URL!;const target=new URL(url)
 assert.equal(target.pathname,"/sismepda_dev");assert.ok(["localhost","127.0.0.1","[::1]"].includes(target.hostname))
 const db=new PrismaClient({adapter:new PrismaPg({connectionString:url},{schema:databaseSchema(url)})})
 assert.equal((await db.$queryRaw<{name:string}[]>`SELECT current_database() AS name`)[0].name,"sismepda_dev")
 const base="http://localhost:3021";const origin="https://uks.smpn2blitar.sch.id"
 const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--port","3021"],{stdio:"ignore",env:{...process.env,AUTH_URL:base,NEXTAUTH_URL:base,AUTH_TRUST_HOST:"true"}})
 const users:string[]=[];const students:string[]=[];let classId:string|undefined
 try{
  let ready=false;for(let i=0;i<50&&!ready;i++){ready=await fetch(base+"/login",{signal:AbortSignal.timeout(1500)}).then(r=>r.ok,()=>false);if(!ready)await setTimeout(500)}assert.ok(ready)
  const schoolClass=await db.schoolClass.create({data:{name:"VIII SIPINTAR TEST "+randomUUID(),grade:"VIII"}});classId=schoolClass.id
  const create=async(label:string)=>{
   const student=await db.student.create({data:{name:label,nis:"SIPINTAR-"+randomUUID(),classId:schoolClass.id}});students.push(student.id)
   const user=await db.user.create({data:{name:label,email:`sipintar-${randomUUID()}@example.invalid`,passwordHash:"fixture-only",isTeacher:false,studentId:student.id}});users.push(user.id)
   const cookie="authjs.session-token="+await encode({secret:process.env.AUTH_SECRET!,salt:"authjs.session-token",token:{id:user.id,sub:user.id},maxAge:600})
   return {student,user,cookie}
  }
  const a=await create("Siswa Fiktif A");const b=await create("Siswa Fiktif B")
  await db.euksVisit.create({data:{studentId:a.student.id,occurredAt:new Date("2026-12-01T00:00:00Z"),complaint:"Keluhan fiktif",treatment:"Tindakan uji",isSynthetic:true}})
  await db.studentHealthMeasurement.create({data:{studentId:a.student.id,measuredAt:new Date("2026-12-01T00:00:00Z"),heightCm:150,weightKg:45,isSynthetic:true}})
  const tokenHash=randomUUID().replaceAll("-","");const code=shortStudentQr(tokenHash)
  await db.studentQrCredential.create({data:{studentId:a.student.id,issuedById:a.user.id,tokenHash,shortTokenHash:qrHash(code)}})
  const call=async(cookie:string,path:string,status:number)=>{
   const res=await fetch(base+"/api/e-uks/portal/"+path,{headers:{Cookie:cookie,Origin:origin},redirect:"manual"})
   assert.equal(res.status,status,path);assert.equal(res.headers.get("cache-control"),"private, no-store");return res.json()
  }
  await call("","me",401);await call("","student?section=card",401)
  const me=await call(a.cookie,"me",200);assert.equal(me.name,"Siswa Fiktif A");assert.equal(me.capabilities.student,true);assert.equal(me.capabilities.scan,false);assert.equal(me.capabilities.counselingReply,false)
  const card=await call(a.cookie,"student?section=card",200);assert.ok(card.qrImage.startsWith("data:image/png;base64,"));assert.equal(card.name,"Siswa Fiktif A")
  assert.equal((await call(a.cookie,"student?section=visits",200)).visits.length,1)
  assert.equal((await call(b.cookie,"student?section=visits",200)).visits.length,0)
  assert.equal((await call(a.cookie,"student?section=measurements",200)).measurements[0].heightCm,150)
  assert.equal((await call(b.cookie,"student?section=measurements",200)).measurements.length,0)
  await call(b.cookie,"student?section=visits&studentId="+a.student.id,400)
  await call(a.cookie,"student?section=card&section=visits",400)
  await db.studentQrCredential.updateMany({where:{studentId:a.student.id},data:{revokedAt:new Date()}})
  assert.equal((await call(a.cookie,"student?section=card",200)).qrImage,null)
  await db.student.update({where:{id:a.student.id},data:{active:false}})
  await call(a.cookie,"student?section=visits",401) // Inactive linked pupil invalidates the current-user session guard.
  await db.user.update({where:{id:b.user.id},data:{active:false}})
  await call(b.cookie,"me",401)
 }finally{
  if(server.pid)spawnSync("taskkill",["/PID",String(server.pid),"/T","/F"],{stdio:"ignore"})
  await db.studentQrCredential.deleteMany({where:{studentId:{in:students}}})
  await db.user.deleteMany({where:{id:{in:users}}})
  await db.student.deleteMany({where:{id:{in:students}}})
  if(classId)await db.schoolClass.delete({where:{id:classId}})
  await db.$disconnect()
 }
})


