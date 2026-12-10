/** Pure credential rules; never log inputs. bcrypt only uses the first 72 bytes. */
export function validPrivatePassword(value: string): boolean {
  return (
    Array.from(value).length >= 15 &&
    value.length <= 128 &&
    new TextEncoder().encode(value).length <= 72 &&
    !/^(.)\1+$/u.test(value) &&
    !["passwordpassword", "123456789012345", "qwertyuiopasdfgh"].includes(
      value.toLowerCase(),
    )
  )
}
export function birthPassword(birthDate: Date | null | undefined) {
  if (!birthDate) return null
  return `${String(birthDate.getUTCDate()).padStart(2, "0")}${String(birthDate.getUTCMonth() + 1).padStart(2, "0")}${String(birthDate.getUTCFullYear()).slice(-2)}`
}
export function credentialVersionMatches(stored: number, claimed: unknown) {
  return (
    stored ===
    (typeof claimed === "number" && Number.isInteger(claimed) ? claimed : 0)
  )
}
