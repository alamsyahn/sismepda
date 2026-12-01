import { strict as assert } from "node:assert"
import { test } from "node:test"
import { sipintarCapabilities } from "../lib/sipintar-access"
import type { AuthorizationContext } from "../lib/rbac-access"

const context = (keys: string[], counselor = false) => ({
  grants: new Set(keys), roles: counselor ? [{ key: "tim_konseling", permissionKeys: keys }] : [],
}) as unknown as AuthorizationContext

test("scan needs both grants, and general grants never confer counseling membership", () => {
  assert.equal(sipintarCapabilities(context(["scan.uks.use"]), false).scan, false)
  assert.equal(sipintarCapabilities(context(["scan.uks.use", "euks.visits.create"]), false).scan, true)
  assert.equal(sipintarCapabilities(context(["euks.counseling.manage"]), false).counselingReply, false)
  assert.equal(sipintarCapabilities(context(["euks.counseling.manage"], true), false).counselingReply, true)
  assert.equal(sipintarCapabilities(context([], true), true).counselingReply, false)
})
