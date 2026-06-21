'use client'

import { useState, useMemo } from 'react'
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
import { Download, Search, RefreshCw, Receipt, ChevronDown, CheckCircle2, ShoppingBag } from 'lucide-react'
import { format } from 'date-fns'
import type { AuditLogEntry } from '@/lib/db/schema'
import { EbaySales } from '@/components/ebay-sales'

interface AuditHistoryProps {
  initialLogs: AuditLogEntry[]
  onRefresh: () => Promise<AuditLogEntry[]>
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
  const [logs, setLogs] = useState<AuditLogEntry[]>(initialLogs)
  const [loading, setLoading] = useState(false)
  const [filters, setFilters] = useState<AuditFilters>({})
  // "all" = flat activity table; "sales" = bid threads that resulted in a sale
  // (from the app's own audit log); "ebay-sales" = real recent sales pulled
  // live from eBay.
  const [view, setView] = useState<'all' | 'sales' | 'ebay-sales'>('all')
  // Which sold bid thread (by bestOfferId) is expanded to show its timeline.
  const [openThreadId, setOpenThreadId] = useState<string | null>(null)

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

  // Group log entries into bid threads (keyed by bestOfferId) and keep only the
  // threads where a real sale occurred — i.e. a non-dry-run "accept" decision
  // that wasn't an API error. Each thread's entries are sorted newest-first so
  // the timeline mirrors eBay's Summary view. The Item ID search filter still
  // applies; decision/mode filters are ignored here since a sale thread needs
  // its full set of entries to be meaningful.
  const salesThreads = useMemo(() => {
    const byThread = new Map<string, AuditLogEntry[]>()
    for (const log of logs) {
      if (filters.itemId && !log.itemId.includes(filters.itemId)) continue
      const key = log.bestOfferId || `item:${log.itemId}`
      const list = byThread.get(key)
      if (list) list.push(log)
      else byThread.set(key, [log])
    }

    const threads: {
      threadId: string
      entries: AuditLogEntry[]
      sale: AuditLogEntry
      salePrice: string
    }[] = []

    for (const [threadId, entries] of byThread) {
      const sale = entries.find((e) => e.decision === 'accept' && !e.isDryRun && !e.apiError)
      if (!sale) continue
      entries.sort(
        (a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime()
      )
      // The buyer pays their offer amount when the seller accepts.
      const salePrice = sale.offerGross
      threads.push({ threadId, entries, sale, salePrice })
    }

    // Most recent sales first.
    threads.sort(
      (a, b) => new Date(b.sale.createdAt!).getTime() - new Date(a.sale.createdAt!).getTime()
    )
    return threads
  }, [logs, filters.itemId])

  // eBay-style label describing what happened at a step (seller's perspective).
  const describeEntry = (entry: AuditLogEntry): string => {
    const dry = entry.isDryRun ? ' (dry run)' : ''
    if (entry.apiError) return `Action failed${dry}`
    switch (entry.decision) {
      case 'accept':
        return `You accepted the offer${dry}`
      case 'decline':
        return `You declined the offer${dry}`
      case 'counter':
        return `You responded with a counteroffer${dry}`
      case 'no_match':
        return `Evaluated — no matching rule${dry}`
      default:
        return `${formatDecision(entry.decision)}${dry}`
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-lg">Audit History</CardTitle>
        <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center">
          {/* View selector: dropdown on mobile, segmented buttons on larger screens */}
          <Select value={view} onValueChange={(v) => setView(v as 'all' | 'sales' | 'ebay-sales')}>
            <SelectTrigger className="sm:hidden w-full h-9" aria-label="History view">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Activity</SelectItem>
              <SelectItem value="sales">
                Sales{salesThreads.length > 0 ? ` (${salesThreads.length})` : ''}
              </SelectItem>
              <SelectItem value="ebay-sales">Past Sales</SelectItem>
            </SelectContent>
          </Select>

          {/* View toggle: all activity vs. sold bid threads */}
          <div className="hidden sm:inline-flex rounded-md border p-0.5" role="tablist" aria-label="History view">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'all'}
              onClick={() => setView('all')}
              className={`px-3 py-1.5 text-sm font-medium rounded-[5px] transition-colors ${
                view === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              All Activity
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'sales'}
              onClick={() => setView('sales')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-[5px] transition-colors ${
                view === 'sales'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Receipt className="h-3.5 w-3.5" />
              Sales
              {salesThreads.length > 0 && (
                <span
                  className={`ml-0.5 rounded-full px-1.5 text-[10px] leading-4 ${
                    view === 'sales' ? 'bg-primary-foreground/20' : 'bg-muted'
                  }`}
                >
                  {salesThreads.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'ebay-sales'}
              onClick={() => setView('ebay-sales')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-[5px] transition-colors ${
                view === 'ebay-sales'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Past Sales
            </button>
          </div>
          <Button variant="outline" onClick={handleRefresh} disabled={loading} aria-label="Refresh" className="w-full justify-center sm:w-9 sm:px-0">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="sm:sr-only">Refresh</span>
          </Button>
          <Button variant="outline" onClick={handleExport} disabled={loading} aria-label="Export CSV" className="w-full justify-center sm:w-9 sm:px-0">
            <Download className="h-4 w-4" />
            <span className="sm:sr-only">Export CSV</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {view === 'all' && (
        <div>
        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <div className="flex flex-col gap-1">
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

          <div className="flex flex-col gap-1">
            <Label className="text-xs">Item ID</Label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8 font-light placeholder:font-light"
                placeholder="Search..."
                value={filters.itemId || ''}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, itemId: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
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

          <div className="flex items-end sm:col-span-2 lg:col-span-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters({})}
              className="w-full sm:w-auto"
            >
              Clear Filters
            </Button>
          </div>
        </div>

        {/* Table (desktop / tablet) */}
        <div className="hidden md:block border rounded-lg overflow-x-auto">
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

        {/* Definition list (mobile) */}
        <div className="md:hidden">
          {filteredLogs.length === 0 ? (
            <div className="border rounded-lg p-3">
              <p className="text-center text-sm text-muted-foreground mb-3">
                No audit records found
              </p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                {[
                  'Time',
                  'Item ID',
                  'Buyer',
                  'Offer',
                  'BIN',
                  'Est. Net',
                  'Rule',
                ].map((label) => (
                  <div key={label} className="flex flex-col">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="text-muted-foreground">-</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredLogs.map((log) => (
                <div
                  key={log.id}
                  className={`border rounded-lg p-3 ${log.isDryRun ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1 flex-wrap">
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
                    <span className="text-sm text-muted-foreground shrink-0">
                      {format(new Date(log.createdAt!), 'MMM d, HH:mm')}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">Item ID</dt>
                      <dd className="font-mono text-xs break-all">{log.itemId}</dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">Buyer</dt>
                      <dd className="break-words">{log.buyerHandle || '-'}</dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">Offer</dt>
                      <dd className="font-medium">${log.offerGross}</dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">BIN</dt>
                      <dd className="text-muted-foreground">${log.binGross || '-'}</dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">Est. Net</dt>
                      <dd>${log.estimatedNet || '-'}</dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">Rule</dt>
                      <dd className="text-muted-foreground break-words">{log.ruleName || '-'}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="text-sm text-muted-foreground mt-4">
          Showing {filteredLogs.length} of {logs.length} records
        </p>
        </div>
        )}

        {view === 'sales' && (
          <div>
            {/* Item ID search for sales */}
            <div className="mb-6 max-w-sm">
              <Label className="text-xs">Item ID</Label>
              <div className="relative mt-1">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-8 font-light placeholder:font-light"
                  placeholder="Search sold items..."
                  value={filters.itemId || ''}
                  onChange={(e) => setFilters((prev) => ({ ...prev, itemId: e.target.value }))}
                />
              </div>
            </div>

            {salesThreads.length === 0 ? (
              <div className="border rounded-lg py-12 text-center">
                <Receipt className="h-8 w-8 mx-auto text-muted-foreground/50 mb-3" />
                <p className="text-sm font-medium text-foreground">No sales yet</p>
                <p className="text-sm text-muted-foreground mt-1 max-w-xs mx-auto">
                  When an offer is accepted, the full bid thread will appear here so you can
                  review how the deal was reached.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {salesThreads.map(({ threadId, entries, sale, salePrice }) => {
                  const isOpen = openThreadId === threadId
                  return (
                    <div key={threadId} className="border rounded-lg overflow-hidden">
                      {/* Sale summary header (click to expand the thread) */}
                      <button
                        type="button"
                        onClick={() => setOpenThreadId(isOpen ? null : threadId)}
                        className="w-full flex items-center justify-between gap-3 p-3 text-left hover:bg-muted/50 transition-colors"
                        aria-expanded={isOpen}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground">
                              Sold to {sale.buyerHandle || 'buyer'}
                            </p>
                            <p className="text-sm text-muted-foreground truncate">
                              Item {sale.itemId}
                              {' · '}
                              {entries.length} {entries.length === 1 ? 'event' : 'events'}
                              {sale.createdAt
                                ? ` · ${format(new Date(sale.createdAt), 'MMM d, yyyy')}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <p className="text-sm font-semibold text-emerald-600">${salePrice}</p>
                            <p className="text-[11px] text-muted-foreground">Sale price</p>
                          </div>
                          <ChevronDown
                            className={`h-4 w-4 text-muted-foreground transition-transform ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {/* eBay-style bid thread timeline */}
                      {isOpen && (
                        <div className="border-t bg-muted/20 p-4">
                          <ol className="relative border-l border-muted-foreground/20 pl-4 space-y-3">
                            {entries.map((entry) => {
                              const counter =
                                entry.counterPrice != null
                                  ? Number(entry.counterPrice)
                                  : entry.counterGross != null
                                  ? Number(entry.counterGross)
                                  : null
                              const failed = !!entry.apiError
                              return (
                                <li key={entry.id} className="relative">
                                  <span
                                    className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-background ${
                                      failed
                                        ? 'bg-red-500'
                                        : entry.decision === 'accept'
                                        ? 'bg-emerald-500'
                                        : entry.decision === 'decline'
                                        ? 'bg-red-500'
                                        : entry.decision === 'counter'
                                        ? 'bg-amber-500'
                                        : 'bg-muted-foreground/40'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="text-sm font-medium text-foreground">
                                      {describeEntry(entry)}
                                    </p>
                                    {entry.createdAt && (
                                      <p className="text-[11px] text-muted-foreground whitespace-nowrap">
                                        {format(new Date(entry.createdAt), 'MMM d, yyyy h:mm a')}
                                      </p>
                                    )}
                                  </div>
                                  <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                                    <span>
                                      Buyer offer:{' '}
                                      <span className="font-medium text-foreground">
                                        ${Number(entry.offerGross).toFixed(2)}
                                      </span>{' '}
                                      ({entry.quantity} × ${Number(entry.offerGross).toFixed(2)})
                                    </span>
                                    {counter != null && (
                                      <span>
                                        Counter price:{' '}
                                        <span className="font-medium text-foreground">
                                          ${counter.toFixed(2)}
                                        </span>
                                      </span>
                                    )}
                                    {entry.ruleName && (
                                      <span>
                                        Rule:{' '}
                                        <span className="font-medium text-foreground">
                                          {entry.ruleName}
                                        </span>
                                      </span>
                                    )}
                                    {entry.estimatedNet != null && (
                                      <span>
                                        Est. net:{' '}
                                        <span className="font-medium text-foreground">
                                          ${Number(entry.estimatedNet).toFixed(2)}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                  {failed && (
                                    <p className="mt-0.5 text-[11px] text-red-600">
                                      Failed: {entry.apiError}
                                    </p>
                                  )}
                                </li>
                              )
                            })}
                          </ol>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            <p className="text-sm text-muted-foreground mt-4">
              {salesThreads.length} {salesThreads.length === 1 ? 'sale' : 'sales'} found
            </p>
          </div>
        )}

        {/* Recent eBay sales (pulled live). Kept mounted but hidden when another
            view is active so its count badge and new-sale notifications keep
            working in the background. */}
        <div className={view === 'ebay-sales' ? '' : 'hidden'}>
          <EbaySales />
        </div>
      </CardContent>
    </Card>
  )
}
