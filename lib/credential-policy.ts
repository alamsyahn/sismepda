/** Pure credential rules; never log inputs. bcrypt only uses the first 72 bytes. */
export const MIN_PASSWORD_LENGTH = 6
export const PASSWORD_LENGTH_MESSAGE = "Kata sandi minimal 6 karakter dan maksimal 72 byte."

export function validPrivatePassword(value: string): boolean {
  return Array.from(value).length >= MIN_PASSWORD_LENGTH &&
    new TextEncoder().encode(value).length <= 72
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
