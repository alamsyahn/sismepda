import { strict as assert } from "node:assert"
import { test } from "node:test"
import { EUKS_PORTAL_ORIGIN, EUKS_PORTAL_LEGACY_ORIGIN, loginDestination } from "../lib/euks-portal"
import { portalOptions, portalResponse, verifyPortalWrite } from "../lib/server-euks-portal"

const backend = "https://app.smpn2blitar.sch.id"

test("SIPINTAR and legacy portal origins retain credentialed CORS and write access", async () => {
  for (const origin of [EUKS_PORTAL_ORIGIN, EUKS_PORTAL_LEGACY_ORIGIN]) {
    const request = new Request(backend + "/api/e-uks/portal/me", { headers: { Origin: origin } })
    assert.doesNotThrow(() => verifyPortalWrite(request))
    for (const response of [portalOptions(request), await portalResponse(request, async () => ({ ok: true }))]) {
      assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin)
      assert.equal(response.headers.get("Access-Control-Allow-Credentials"), "true")
      assert.equal(response.headers.get("Cache-Control"), "private, no-store")
      assert.equal(response.headers.get("Vary"), "Origin")
    }
    assert.equal(loginDestination(origin + "/", backend), EUKS_PORTAL_ORIGIN + "/")
  }
})

test("portal domain transition does not trust other origins or external login paths", () => {
  for (const origin of [null, "null", "http://sipintar.smpn2blitar.sch.id", "https://sipintar.smpn2blitar.sch.id.evil.invalid", "https://evil.invalid"]) {
    const request = new Request(backend + "/api/e-uks/portal/me", { headers: origin ? { Origin: origin } : {} })
    assert.throws(() => verifyPortalWrite(request), /Permintaan ditolak/)
    assert.equal(portalOptions(request).headers.has("Access-Control-Allow-Origin"), false)
  }
  for (const origin of [EUKS_PORTAL_ORIGIN, EUKS_PORTAL_LEGACY_ORIGIN]) {
    assert.equal(loginDestination(origin + "/curhat", backend), "/")
    assert.equal(loginDestination(origin + "/?next=https://evil.invalid", backend), "/")
  }
  assert.equal(loginDestination("https://evil.invalid/", backend), "/")
  assert.equal(loginDestination("/e-uks", backend), backend + "/e-uks")
})
