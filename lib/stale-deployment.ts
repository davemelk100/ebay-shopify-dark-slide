/**
 * Helpers for recovering from Next.js "stale deployment" errors.
 *
 * When a new version of the app is deployed while a user still has an older
 * page loaded, the client holds server-action IDs that no longer exist on the
 * server. Invoking one then throws:
 *
 *   Server Action "xxxxx" was not found on the server.
 *
 * Re-running the action can never succeed against the loaded bundle — the only
 * fix is to load the new build via a full page reload. These helpers detect
 * that specific error and trigger a single reload (guarded so we never loop).
 */

const RELOAD_GUARD_KEY = 'v0-stale-action-reloaded'

/**
 * Returns true if the given error is the Next.js "Server Action was not found"
 * error caused by a stale client bundle after a new deployment.
 */
export function isStaleServerActionError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (!message) return false
  return (
    message.includes('Server Action') &&
    (message.includes('was not found on the server') ||
      message.includes('failed-to-find-server-action'))
  )
}

/**
 * Forces a one-time full page reload to pick up the freshly deployed bundle.
 * Uses sessionStorage as a guard so a persistent failure can't cause an
 * infinite reload loop within the same tab session.
 */
export function reloadForStaleDeployment(): void {
  if (typeof window === 'undefined') return
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY)) return
    sessionStorage.setItem(RELOAD_GUARD_KEY, '1')
  } catch {
    // sessionStorage may be unavailable (private mode, etc.) — reload anyway.
  }
  window.location.reload()
}

/**
 * Clears the reload guard. Call this after a successful server-action response
 * so a later (genuinely new) stale-deployment error can still trigger a reload.
 */
export function clearStaleDeploymentGuard(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(RELOAD_GUARD_KEY)
  } catch {
    // ignore
  }
}
