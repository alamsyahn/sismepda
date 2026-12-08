import { strict as assert } from "node:assert"
import { test } from "node:test"
import { sipintarCapabilities } from "../lib/sipintar-access"
import type { AuthorizationContext } from "../lib/rbac-access"

const context = (keys: string[], counselor = false) => ({
  grants: new Set(keys), roles: counselor ? [{ key: "tim_konseling", permissionKeys: keys }] : [],
}) as unknown as AuthorizationContext

test("summary grants stay independent for visits and nutrition", () => {
  const overview = sipintarCapabilities(context(["euks.overview.read"]), false)
  assert.equal(overview.summary, true)
  assert.equal(overview.overview, true)
  assert.equal(overview.nutrition, false)
  const nutrition = sipintarCapabilities(context(["euks.measurements.read"]), false)
  assert.equal(nutrition.summary, true)
  assert.equal(nutrition.overview, false)
  assert.equal(sipintarCapabilities(context([]), false).summary, false)
})

test("scan needs both grants, and general grants never confer counseling membership", () => {
  assert.equal(sipintarCapabilities(context(["scan.uks.use"]), false).scan, false)
  assert.equal(sipintarCapabilities(context(["scan.uks.use", "euks.visits.create"]), false).scan, true)
  assert.equal(sipintarCapabilities(context(["euks.counseling.manage"]), false).counselingReply, false)
  assert.equal(sipintarCapabilities(context(["euks.counseling.manage"], true), false).counselingReply, true)
  assert.equal(sipintarCapabilities(context([], true), true).counselingReply, false)
})

test("magazine management needs both current content grants", () => {
  assert.equal(sipintarCapabilities(context([]), false).magazineManage, false)
  assert.equal(sipintarCapabilities(context(["euks.content.read"]), false).magazineManage, false)
  assert.equal(sipintarCapabilities(context(["euks.magazines.manage"]), false).magazineManage, false)
  assert.equal(sipintarCapabilities(context(["euks.content.read", "euks.magazines.manage"]), false).magazineManage, true)
})
