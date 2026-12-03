import { auth } from "@/auth"

export default auth

export const config = {
  // Magazine handlers authorize themselves. Excluding uploads avoids the
  // proxy's 10 MB body clone truncating PDFs before the slot policy runs.
  matcher: ["/((?!api/auth|api/e-uks/portal/magazines(?:/|$)|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
}
