import { Suspense } from "react"
import { redirect } from "next/navigation"
import { headers } from "next/headers"
import { auth } from "@/lib/auth"
import { AuthForm } from "@/components/auth-form"

/**
 * Open registration: anyone can create an account with an email and password.
 * An optional `?invite=` param pre-fills the email (e.g. from an invite link),
 * but it is no longer required.
 */
export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>
}) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect("/")

  const { invite } = await searchParams
  const defaultEmail = invite ? invite.trim().toLowerCase() : ""

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Suspense fallback={null}>
        <AuthForm mode="sign-up" defaultEmail={defaultEmail} />
      </Suspense>
    </main>
  )
}
