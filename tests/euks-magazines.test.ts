import assert from "node:assert/strict"
import { test } from "node:test"
import { builtinMagazines, isMagazinePdf, magazineMetadata, normalizeMagazineUrl } from "../lib/euks-magazines"
import { assertUploadAllowed, resolveUploadPolicy, UploadPolicyError } from "../lib/upload-policy"

test("magazine readers canonicalize provider links including Drive resource keys", () => {
  assert.equal(normalizeMagazineUrl("heyzine", "https://heyzine.com/flip-book/ebb6b60899.html?foo=1#page/7"), "https://heyzine.com/flip-book/ebb6b60899.html#page/1")
  for (const input of ["https://drive.google.com/file/d/fictional_file_id/view?usp=sharing", "https://drive.google.com/open?id=fictional_file_id", "https://drive.google.com/uc?export=download&id=fictional_file_id"]) {
    assert.equal(normalizeMagazineUrl("drive", input), "https://drive.google.com/file/d/fictional_file_id/preview")
  }
  assert.equal(normalizeMagazineUrl("drive", "https://drive.google.com/file/d/fictional_file_id/view?resourcekey=0-testKey"), "https://drive.google.com/file/d/fictional_file_id/preview?resourcekey=0-testKey")
  assert.equal(normalizeMagazineUrl("pdf", "javascript:ignored"), null)
})

test("reader URLs reject untrusted hosts, folder links, credentials, ports and scripts", () => {
  for (const input of ["javascript:alert(1)", "http://heyzine.com/flip-book/ebb6b60899.html", "https://heyzine.com.evil.test/flip-book/ebb6b60899.html", "https://user@heyzine.com/flip-book/ebb6b60899.html", "https://heyzine.com:8443/flip-book/ebb6b60899.html", "https://127.0.0.1/flip-book/ebb6b60899.html", "https://heyzine.com/flip-book/invalid.html"]) {
    assert.throws(() => normalizeMagazineUrl("heyzine", input))
  }
  for (const input of ["https://drive.google.com/drive/folders/fictional_file_id", "https://drive.google.com.evil.test/file/d/fictional_file_id/view", "https://drive.google.com/file/d/short/view", "https://example.com/file/d/fictional_file_id/view"]) {
    assert.throws(() => normalizeMagazineUrl("drive", input))
  }
})

test("PDF uploads check content, policy and configurable limits independently of extensions", () => {
  assert.equal(isMagazinePdf(Buffer.from("%PDF-1.7\nfictional\n%%EOF")), true)
  assert.equal(isMagazinePdf(Buffer.from("<html>not a pdf</html>")), false)
  assert.equal(isMagazinePdf(Buffer.from("%PDF-1.7\ntruncated")), false)
  assert.throws(() => assertUploadAllowed("euks.magazine.pdf", { size: 20, detectedMimeType: "text/html" }), (error: unknown) => error instanceof UploadPolicyError && error.status === 415)
  const limit = resolveUploadPolicy("euks.magazine.pdf", { slotOverrides: { "euks.magazine.pdf": 1024 * 1024 } })
  assert.equal(limit.maxBytes, 1024 * 1024)
  assert.throws(() => assertUploadAllowed("euks.magazine.pdf", { size: limit.maxBytes + 1, detectedMimeType: "application/pdf" }, { slotOverrides: { "euks.magazine.pdf": limit.maxBytes } }), (error: unknown) => error instanceof UploadPolicyError && error.status === 413)
  assert.throws(() => assertUploadAllowed("euks.magazine.cover", { size: 100, detectedMimeType: "image/svg+xml" }), (error: unknown) => error instanceof UploadPolicyError && error.status === 415)
})

test("catalogue preserves all six existing magazines and validates edited metadata", () => {
  assert.equal(builtinMagazines.length, 6)
  assert.equal(new Set(builtinMagazines.map(item => item.id)).size, 6)
  const base = { ...builtinMagazines[0], sourceUrl: builtinMagazines[0].sourceUrl!, published: "true" }
  assert.equal(magazineMetadata.safeParse(base).success, true)
  for (const change of [{ title: " " }, { title: "x\nspoof" }, { category: "x".repeat(81) }, { version: -1 }, { published: "yes" }, { sourceType: "html" }]) assert.equal(magazineMetadata.safeParse({ ...base, ...change }).success, false)
})
