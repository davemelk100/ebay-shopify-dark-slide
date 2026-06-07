'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { UserPlus, Trash2, Copy, Check, Mail, ShieldCheck } from 'lucide-react'
import { addAllowedEmail, removeAllowedEmail } from '@/app/actions/allowlist'
import type { AllowedEmail } from '@/lib/db/schema'

type AllowlistEntry = AllowedEmail & { hasAccount: boolean }

interface AllowlistManagerProps {
  initialEntries: AllowlistEntry[]
}

export function AllowlistManager({ initialEntries }: AllowlistManagerProps) {
  const [entries, setEntries] = useState<AllowlistEntry[]>(initialEntries)
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const fd = new FormData()
      fd.append('email', email)
      const result = await addAllowedEmail(fd)
      if (result.success && result.entry) {
        setEntries((prev) => [...prev, result.entry as AllowlistEntry])
        setEmail('')
      } else {
        setError(result.error || 'Failed to add email')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleRemove = async (id: string) => {
    if (!confirm('Remove this email from the allowlist?')) return
    setError(null)
    const result = await removeAllowedEmail(id)
    if (result.success) {
      setEntries((prev) => prev.filter((entry) => entry.id !== id))
    } else {
      setError(result.error || 'Failed to remove email')
    }
  }

  const copyInviteLink = async (entryEmail: string, id: string) => {
    const url = `${window.location.origin}/sign-up?invite=${encodeURIComponent(entryEmail)}`
    await navigator.clipboard.writeText(url)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <CardTitle>Access Control</CardTitle>
        </div>
        <CardDescription>
          Only people whose email is on this allowlist can create an account. Add a teammate, then
          share their invite link so they can set a password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2">
          <Input
            type="email"
            placeholder="teammate@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            aria-label="Email to allow"
          />
          <Button type="submit" disabled={loading} className="shrink-0">
            <UserPlus className="mr-2 h-4 w-4" />
            {loading ? 'Adding...' : 'Add to allowlist'}
          </Button>
        </form>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="space-y-2">
          {entries.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Mail className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">No allowed emails yet. Add one above to invite a user.</p>
            </div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">{entry.email}</p>
                  <div className="flex items-center gap-2 mt-1">
                    {entry.hasAccount ? (
                      <Badge variant="secondary" className="text-xs">
                        Account active
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs">
                        Invite pending
                      </Badge>
                    )}
                    {entry.invitedBy && (
                      <span className="text-xs text-muted-foreground truncate">
                        invited by {entry.invitedBy}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!entry.hasAccount && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => copyInviteLink(entry.email, entry.id)}
                      aria-label={`Copy invite link for ${entry.email}`}
                    >
                      {copiedId === entry.id ? (
                        <Check className="h-4 w-4 text-green-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemove(entry.id)}
                    disabled={entry.hasAccount}
                    aria-label={`Remove ${entry.email}`}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  )
}
