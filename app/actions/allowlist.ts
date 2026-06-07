'use server'

import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { allowedEmail, user as userTable } from '@/lib/db/schema'
import { asc, eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'

/**
 * The allowlist governs who is permitted to create an account. It is global
 * (not per-user scoped) because it controls signup for the whole app. Every
 * action still requires an authenticated session — only signed-in operators
 * can view or modify who else is allowed in.
 */
async function requireSession() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error('Unauthorized')
  return session
}

function normalizeEmail(raw: string) {
  return raw.trim().toLowerCase()
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function getAllowedEmails() {
  await requireSession()

  // Join against the user table so we can show whether each invite has been
  // claimed (an account actually exists for that email).
  const rows = await db
    .select()
    .from(allowedEmail)
    .orderBy(asc(allowedEmail.createdAt))

  const users = await db.select({ email: userTable.email }).from(userTable)
  const registered = new Set(users.map((u) => u.email.toLowerCase()))

  return rows.map((row) => ({
    ...row,
    hasAccount: registered.has(row.email.toLowerCase()),
  }))
}

export async function addAllowedEmail(formData: FormData) {
  const session = await requireSession()
  const email = normalizeEmail(String(formData.get('email') ?? ''))

  if (!email || !EMAIL_RE.test(email)) {
    return { success: false, error: 'Enter a valid email address' }
  }

  const existing = await db
    .select()
    .from(allowedEmail)
    .where(eq(allowedEmail.email, email))
    .limit(1)

  if (existing.length > 0) {
    return { success: false, error: 'That email is already on the allowlist' }
  }

  const [created] = await db
    .insert(allowedEmail)
    .values({ email, invitedBy: session.user.email })
    .returning()

  revalidatePath('/')
  return { success: true, entry: { ...created, hasAccount: false } }
}

export async function removeAllowedEmail(id: string) {
  await requireSession()

  const [entry] = await db
    .select()
    .from(allowedEmail)
    .where(eq(allowedEmail.id, id))
    .limit(1)

  if (!entry) {
    return { success: false, error: 'Entry not found' }
  }

  // Block removing an email that already has a live account, so an operator
  // cannot accidentally orphan an active user via the allowlist screen.
  const account = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, entry.email))
    .limit(1)

  if (account.length > 0) {
    return {
      success: false,
      error: 'This email already has an account. Remove the account first.',
    }
  }

  await db.delete(allowedEmail).where(eq(allowedEmail.id, id))
  revalidatePath('/')
  return { success: true }
}
