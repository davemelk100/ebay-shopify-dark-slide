'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Download, Search, RefreshCw } from 'lucide-react'
import { format } from 'date-fns'
import type { AuditLog } from '@/lib/db/schema'

interface AuditHistoryProps {
  initialLogs: AuditLog[]
  onRefresh: () => Promise<AuditLog[]>
  onExport: (filters: AuditFilters) => Promise<string>
}

export interface AuditFilters {
  decision?: string
  itemId?: string
  startDate?: string
  endDate?: string
  isDryRun?: boolean
}

const DECISION_COLORS: Record<string, string> = {
  accept: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
  decline: 'bg-red-500/10 text-red-600 border-red-500/20',
  counter: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
  would_have_accept: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20 opacity-60',
  would_have_decline: 'bg-red-500/10 text-red-600 border-red-500/20 opacity-60',
  would_have_counter: 'bg-amber-500/10 text-amber-600 border-amber-500/20 opacity-60',
  no_match: 'bg-gray-500/10 text-gray-600 border-gray-500/20',
}

export function AuditHistory({ initialLogs, onRefresh, onExport }: AuditHistoryProps) {
  const [logs, setLogs] = useState<AuditLog[]>(initialLogs)
  const [loading, setLoading] = useState(false)
  const [filters, setFilters] = useState<AuditFilters>({})

  const handleRefresh = async () => {
    setLoading(true)
    const newLogs = await onRefresh()
    setLogs(newLogs)
    setLoading(false)
  }

  const handleExport = async () => {
    setLoading(true)
    const csv = await onExport(filters)
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `audit-log-${format(new Date(), 'yyyy-MM-dd')}.csv`
    a.click()
    URL.revokeObjectURL(url)
    setLoading(false)
  }

  const filteredLogs = logs.filter((log) => {
    if (filters.decision && log.decision !== filters.decision) return false
    if (filters.itemId && !log.itemId.includes(filters.itemId)) return false
    if (filters.isDryRun !== undefined && log.isDryRun !== filters.isDryRun) return false
    return true
  })

  const formatDecision = (decision: string) => {
    return decision.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-lg">Audit History</CardTitle>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport} disabled={loading}>
            <Download className="mr-2 h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {/* Filters */}
        <div className="grid grid-cols-4 gap-4 mb-6">
          <div>
            <Label className="text-xs">Decision</Label>
            <Select
              value={filters.decision || 'all'}
              onValueChange={(v) =>
                setFilters((prev) => ({
                  ...prev,
                  decision: v === 'all' ? undefined : v,
                }))
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Decisions</SelectItem>
                <SelectItem value="accept">Accept</SelectItem>
                <SelectItem value="decline">Decline</SelectItem>
                <SelectItem value="counter">Counter</SelectItem>
                <SelectItem value="no_match">No Match</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs">Item ID</Label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Search..."
                value={filters.itemId || ''}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, itemId: e.target.value }))
                }
              />
            </div>
          </div>

          <div>
            <Label className="text-xs">Mode</Label>
            <Select
              value={filters.isDryRun === undefined ? 'all' : filters.isDryRun ? 'dry' : 'live'}
              onValueChange={(v) =>
                setFilters((prev) => ({
                  ...prev,
                  isDryRun: v === 'all' ? undefined : v === 'dry',
                }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="live">Live</SelectItem>
                <SelectItem value="dry">Dry Run</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters({})}
            >
              Clear Filters
            </Button>
          </div>
        </div>

        {/* Table */}
        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Item ID</TableHead>
                <TableHead>Buyer</TableHead>
                <TableHead className="text-right">Offer</TableHead>
                <TableHead className="text-right">BIN</TableHead>
                <TableHead className="text-right">Est. Net</TableHead>
                <TableHead>Decision</TableHead>
                <TableHead>Rule</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLogs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    No audit records found
                  </TableCell>
                </TableRow>
              ) : (
                filteredLogs.map((log) => (
                  <TableRow key={log.id} className={log.isDryRun ? 'opacity-60' : ''}>
                    <TableCell className="text-sm">
                      {format(new Date(log.createdAt!), 'MMM d, HH:mm')}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{log.itemId}</TableCell>
                    <TableCell className="text-sm">{log.buyerHandle || '-'}</TableCell>
                    <TableCell className="text-right font-medium">
                      ${log.offerGross}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      ${log.binGross || '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      ${log.estimatedNet || '-'}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Badge
                          variant="outline"
                          className={DECISION_COLORS[log.decision] || ''}
                        >
                          {formatDecision(log.decision)}
                        </Badge>
                        {log.isDryRun && (
                          <Badge variant="secondary" className="text-xs">
                            Dry
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {log.ruleName || '-'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <p className="text-xs text-muted-foreground mt-4">
          Showing {filteredLogs.length} of {logs.length} records
        </p>
      </CardContent>
    </Card>
  )
}
