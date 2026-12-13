import { auth } from "@/auth"

export default auth

export const config = {
  // Magazine handlers authorize themselves. Excluding uploads avoids the
  // proxy's 10 MB body clone truncating PDFs before the slot policy runs.
  // The workspace handoff authorizes itself. In particular DELETE must not
  // acquire an automatically refreshed session cookie after clearing it.
  // The SELARAS class accounts route authenticates signed server requests.
  matcher: ["/((?!api/auth|api/e-uks/portal/magazines(?:/|$)|api/e-uks/portal/workspace(?:/|$)|api/internal/selaras/class-accounts(?:/|$)|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
}
