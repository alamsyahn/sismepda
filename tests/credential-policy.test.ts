import { test } from "node:test"
import { strict as assert } from "node:assert"
import {
  birthPassword,
  credentialVersionMatches,
  validPrivatePassword,
} from "../lib/credential-policy"
test("credentials reject weak defaults and bcrypt truncation; legacy claims cannot survive reset", () => {
  assert.equal(birthPassword(new Date("2013-06-05")), "050613")
  assert.equal(birthPassword(null), null)
  assert.equal(validPrivatePassword("050613"), false)
  assert.equal(validPrivatePassword("🙂😀😃😄😁😆😅😂🤣🥲☺️😊"), false)
  assert.equal(validPrivatePassword("123456789012345"), false)
  assert.equal(validPrivatePassword("a".repeat(20)), false)
  assert.equal(validPrivatePassword("🙂".repeat(19)), false)
  assert.equal(validPrivatePassword("Tiga kata pribadi fiktif 903!"), true)
  assert.equal(credentialVersionMatches(0, undefined), true)
  assert.equal(credentialVersionMatches(1, undefined), false)
  assert.equal(credentialVersionMatches(1, 0), false)
  assert.equal(credentialVersionMatches(2, 2), true)
})
