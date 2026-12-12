import { test } from "node:test"
import { strict as assert } from "node:assert"
import {
  birthPassword,
  credentialVersionMatches,
  validPrivatePassword,
} from "../lib/credential-policy"
test("credentials accept six characters without composition rules and reject bcrypt truncation", () => {
  assert.equal(birthPassword(new Date("2013-06-05")), "050613")
  assert.equal(birthPassword(null), null)
  assert.equal(validPrivatePassword("05061"), false)
  assert.equal(validPrivatePassword("🙂".repeat(6)), true)
  assert.equal(validPrivatePassword("123456"), true)
  assert.equal(validPrivatePassword("a".repeat(6)), true)
  assert.equal(validPrivatePassword("🙂".repeat(19)), false)
  assert.equal(validPrivatePassword("Tiga kata pribadi fiktif 903!"), true)
  assert.equal(credentialVersionMatches(0, undefined), true)
  assert.equal(credentialVersionMatches(1, undefined), false)
  assert.equal(credentialVersionMatches(1, 0), false)
  assert.equal(credentialVersionMatches(2, 2), true)
})
