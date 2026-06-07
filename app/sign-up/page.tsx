import { Suspense } from "react"
import { redirect } from "next/navigation"
import { headers } from "next/headers"
import { auth } from "@/lib/auth"
import { pool } from "@/lib/db"
import { AuthForm } from "@/components/auth-form"

/**
 * Sign-up is invite-only. The page is only reachable with a valid `?invite=`
 * email that exists in the allowlist and has not yet been used to create an
 * account. Any other access is redirected to sign-in. The allowlist hook in
 * lib/auth.ts is the authoritative enforcement; this page guard just avoids
 * showing a dead-end form.
 */
export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>
}) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect("/")

  const { invite } = await searchParams
  if (!invite) redirect("/sign-in")

  const { rows } = await pool.query(
    'SELECT 1 FROM "allowed_email" WHERE lower("email") = $1 AND "usedAt" IS NULL LIMIT 1',
    [invite.trim().toLowerCase()],
  )
  if (rows.length === 0) redirect("/sign-in")

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Suspense fallback={null}>
        <AuthForm mode="sign-up" defaultEmail={invite.trim().toLowerCase()} />
      </Suspense>
    </main>
  )
}
