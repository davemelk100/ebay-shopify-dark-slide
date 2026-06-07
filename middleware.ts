import { NextResponse, type NextRequest } from "next/server"
import { getSessionCookie } from "better-auth/cookies"

/**
 * Edge route guard. This is a fast first gate that checks for the presence of a
 * valid Better Auth session cookie and redirects unauthenticated users to
 * /sign-in. It is NOT the authoritative check — server pages and server actions
 * still call auth.api.getSession() to validate the session against the database.
 *
 * Public routes (sign-in, password reset, the Better Auth handler, and the eBay
 * webhook which authenticates via its own verification token) are excluded via
 * the matcher below.
 */
export function middleware(request: NextRequest) {
  const sessionCookie = getSessionCookie(request)

  if (!sessionCookie) {
    const signInUrl = new URL("/sign-in", request.url)
    // Preserve where the user was headed so we can send them back after login.
    const { pathname, search } = request.nextUrl
    if (pathname !== "/") {
      signInUrl.searchParams.set("redirect", pathname + search)
    }
    return NextResponse.redirect(signInUrl)
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - sign-in, sign-up, forgot-password, reset-password (auth pages)
     * - api/auth/* (Better Auth handler)
     * - api/ebay/notifications (public webhook, verified by its own token)
     * - Next.js internals and static assets
     */
    "/((?!sign-in|sign-up|forgot-password|reset-password|api/auth|api/ebay/notifications|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
}
