import { betterAuth } from "better-auth"
import { Pool } from "pg"
import { Resend } from "resend"

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Neon computes autosuspend and the control plane can briefly stall while a
  // compute wakes. Without an explicit timeout, pg waits the full ~60s OS TCP
  // timeout before erroring, which makes login appear to "hang". Fail fast and
  // let Better Auth surface a retryable error instead.
  connectionTimeoutMillis: 10_000,
  // Recycle idle/stale sockets so we don't hand Better Auth a dead connection
  // left over from a prior autosuspend.
  idleTimeoutMillis: 30_000,
  max: 10,
  allowExitOnIdle: true,
})

// A pool-level error listener prevents an unhandled 'error' event (e.g. when
// Neon drops an idle connection) from crashing the process.
pool.on("error", (err) => {
  console.log("[v0] auth pg pool error:", err.message)
})

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

// Resend's shared `onboarding@resend.dev` sender only delivers to the Resend
// account owner. Set RESEND_FROM_EMAIL (an address on a domain you've verified
// at https://resend.com/domains) so password-reset emails reach every user.
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "eBay Automation <onboarding@resend.dev>"

const getBaseURL = () => {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  if (process.env.V0_RUNTIME_URL) return process.env.V0_RUNTIME_URL
  return "http://localhost:3000"
}

const getTrustedOrigins = () => {
  const origins: string[] = []
  if (process.env.BETTER_AUTH_URL) origins.push(process.env.BETTER_AUTH_URL)
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    origins.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
  if (process.env.VERCEL_URL) origins.push(`https://${process.env.VERCEL_URL}`)
  if (process.env.V0_RUNTIME_URL) origins.push(process.env.V0_RUNTIME_URL)
  // The v0 preview renders the app inside an iframe whose Origin is a v0/Vercel
  // preview domain that differs from the VM runtime URL. Allow those via
  // wildcard patterns so login works in the preview as well as on Vercel.
  origins.push(
    "https://*.vusercontent.net",
    "https://*.v0.app",
    "https://*.v0.dev",
    "https://*.vercel.app",
  )
  return origins
}

/**
 * Invite/allowlist gate: an email may only create an account if it exists in
 * the `allowed_email` table. This is enforced at the database-hook level so it
 * holds even if the sign-up HTTP endpoint is called directly.
 */
async function isEmailAllowed(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase()
  const { rows } = await pool.query(
    'SELECT 1 FROM "allowed_email" WHERE lower("email") = $1 LIMIT 1',
    [normalized],
  )
  return rows.length > 0
}

export const auth = betterAuth({
  database: pool,
  baseURL: getBaseURL(),
  trustedOrigins: getTrustedOrigins(),
  emailAndPassword: {
    enabled: true,
    // Open registration is disabled via the allowlist hook below; login + reset stay on.
    minPasswordLength: 10,
    sendResetPassword: async ({ user, url }) => {
      if (!resend) {
        console.log("[v0] RESEND_API_KEY not configured, skipping password reset email")
        return
      }
      await resend.emails.send({
        from: FROM_EMAIL,
        to: [user.email],
        subject: "Reset your password",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #1f2937;">Reset your password</h2>
            <p style="color: #4b5563;">We received a request to reset the password for your account. Click the button below to choose a new password. This link expires in 1 hour.</p>
            <p style="margin: 24px 0;">
              <a href="${url}" style="background: #1f2937; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold;">Reset password</a>
            </p>
            <p style="color: #9ca3af; font-size: 0.8rem;">If you didn't request this, you can safely ignore this email.</p>
          </div>
        `,
      })
    },
  },
  // Protect auth endpoints from brute-force/abuse. Stricter limits on sign-in and reset.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/forget-password": { window: 60, max: 3 },
      "/reset-password": { window: 60, max: 5 },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh daily (rolling sessions)
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const allowed = await isEmailAllowed(user.email)
          if (!allowed) {
            throw new Error("Registration is invite-only. This email is not on the allowlist.")
          }
          return { data: user }
        },
        after: async (user) => {
          // Mark the invite as consumed so it can't be reused.
          await pool.query(
            'UPDATE "allowed_email" SET "usedAt" = now() WHERE lower("email") = $1 AND "usedAt" IS NULL',
            [user.email.trim().toLowerCase()],
          )
        },
      },
    },
  },
  advanced: {
    // The app is always rendered inside the v0 preview, which is a cross-site
    // iframe served over HTTPS — in BOTH development and production. A
    // SameSite=Lax cookie is NOT sent on a cross-site iframe navigation, so
    // gating these settings on NODE_ENV caused refreshes to drop the session
    // and bounce the user to /sign-in. We therefore always use:
    //   - useSecureCookies: cookie NAME gets the `__Secure-` prefix (matches
    //     what the middleware's getSessionCookie() looks for on https).
    //   - sameSite "none" + secure: cookie is sent on cross-site iframe requests.
    //   - partitioned: satisfies Chrome's CHIPS / third-party cookie rules so
    //     the cookie survives a refresh inside the iframe.
    //   - httpOnly: keep the session token inaccessible to client JS.
    useSecureCookies: true,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "none",
      secure: true,
      partitioned: true,
    },
  },
})
