'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { UserPlus, Trash2, ShieldPlus, Users } from 'lucide-react'
import { addRuleAdmin, removeRuleAdmin } from '@/app/actions/rules'
import type { RuleAdmin } from '@/lib/db/schema'

interface RuleAdminsManagerProps {
  initialAdmins: RuleAdmin[]
}

export function RuleAdminsManager({ initialAdmins }: RuleAdminsManagerProps) {
  const [admins, setAdmins] = useState<RuleAdmin[]>(initialAdmins)
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const result = await addRuleAdmin(email)
      if (result.success && result.admin) {
        setAdmins((prev) => [result.admin as RuleAdmin, ...prev])
        setEmail('')
      } else {
        setError(result.error || 'Failed to add admin')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleRemove = async (id: string) => {
    if (!confirm('Remove this backup admin? They will no longer be able to edit rules.')) return
    setError(null)
    const result = await removeRuleAdmin(id)
    if (result.success) {
      setAdmins((prev) => prev.filter((admin) => admin.id !== id))
    } else {
      setError(result.error || 'Failed to remove admin')
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShieldPlus className="h-5 w-5 text-primary" />
          <CardTitle>Backup Rule Admins</CardTitle>
        </div>
        <CardDescription>
          Designate trusted users who can edit the shared ruleset alongside you. There is still only
          one ruleset that governs every account &mdash; backup admins simply gain permission to
          change it. Only you can manage this list.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2">
          <Input
            type="email"
            placeholder="backup-admin@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            aria-label="Email to designate as backup admin"
          />
          <Button type="submit" disabled={loading} className="shrink-0">
            <UserPlus className="mr-2 h-4 w-4" />
            {loading ? 'Adding...' : 'Add admin'}
          </Button>
        </form>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="space-y-2">
          {admins.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">
                No backup admins yet. Add a trusted teammate&apos;s email to let them edit the rules.
              </p>
            </div>
          ) : (
            admins.map((admin) => (
              <div
                key={admin.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">{admin.email}</p>
                  {admin.addedBy && (
                    <span className="text-sm text-muted-foreground truncate">
                      added by {admin.addedBy}
                    </span>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRemove(admin.id)}
                  aria-label={`Remove ${admin.email}`}
                  className="shrink-0"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  )
}
