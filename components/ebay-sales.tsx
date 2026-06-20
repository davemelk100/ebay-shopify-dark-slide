'use client'

import { useState, useEffect, useCallback, useRef, Fragment } from 'react'
import { getEbaySales, type EbaySale } from '@/app/actions/ebay'
import { getAuditLogsForItems, type AuditLog } from '@/app/actions/rules'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { User, Bell, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock, LayoutGrid, Table2, History, ChevronDown, Loader2 } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { format } from 'date-fns'

interface EbaySalesProps {
  onStatsChange?: (count: number, total: number) => void
}

export function EbaySales({ onStatsChange }: EbaySalesProps) {
  const [sales, setSales] = useState<EbaySale[]>([])
  // Full count of sales tracked in the database (the UI only shows the 10 most
  // recent, but every observed sale is persisted going forward).
  const [totalTracked, setTotalTracked] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasFetched, setHasFetched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [newSaleIds, setNewSaleIds] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(10)
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card')
  const previousSaleIds = useRef<Set<string>>(new Set())
  const isFirstLoad = useRef(true)

  // Bid & offer history (eBay-style timeline) per sold item, lazily loaded from
  // the audit log when a sale row is expanded. Keyed by the sale's itemId.
  const [openHistoryId, setOpenHistoryId] = useState<string | null>(null)
  const [historyByItem, setHistoryByItem] = useState<Map<string, AuditLog[]>>(new Map())
  const [historyLoadingId, setHistoryLoadingId] = useState<string | null>(null)
  const [historyErrorId, setHistoryErrorId] = useState<string | null>(null)

  // Toggle the bid/offer history thread for a sold item. Lazily loads audit-log
  // entries for the item the first time it's opened.
  const toggleHistory = async (itemId: string) => {
    if (openHistoryId === itemId) {
      setOpenHistoryId(null)
      return
    }
    setOpenHistoryId(itemId)
    setHistoryErrorId(null)
    if (historyByItem.has(itemId)) return

    setHistoryLoadingId(itemId)
    try {
      const res = await getAuditLogsForItems([itemId])
      if (res.success && res.logs) {
        setHistoryByItem(prev => new Map(prev).set(itemId, res.logs!))
      } else {
        setHistoryErrorId(itemId)
      }
    } catch {
      setHistoryErrorId(itemId)
    } finally {
      setHistoryLoadingId(null)
    }
  }

  // eBay-style label describing each event in the thread (seller's perspective).
  const describeHistoryEntry = (entry: AuditLog): string => {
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
        return `${entry.decision.charAt(0).toUpperCase() + entry.decision.slice(1)}${dry}`
    }
  }

  // Renders the bid/offer history timeline for a sold item. When this app has
  // recorded audit entries for the item they're shown; otherwise (e.g. sales
  // eBay completed outside this app) we synthesize the completed-sale event from
  // the sale record so a thread of activity is always available.
  const renderHistory = (sale: EbaySale) => {
    const itemId = sale.itemId
    if (historyLoadingId === itemId) {
      return (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading history...
        </div>
      )
    }
    if (historyErrorId === itemId) {
      return <p className="text-sm text-red-600 py-2">Couldn&apos;t load bid history.</p>
    }
    const entries = historyByItem.get(itemId) ?? []
    if (entries.length === 0) {
      // Fallback timeline built from the sale record itself.
      return (
        <ol className="relative border-l border-muted-foreground/20 pl-4 space-y-3">
          <li className="relative">
            <span
              className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-background bg-green-500"
              aria-hidden="true"
            />
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium text-foreground">Sale completed on eBay</p>
              {sale.saleTime && (
                <p className="text-[11px] text-muted-foreground whitespace-nowrap">
                  {format(new Date(sale.saleTime), 'MMM d, yyyy h:mm a')}
                </p>
              )}
            </div>
            <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
              {sale.buyerUserId && (
                <span>
                  Buyer: <span className="font-medium text-foreground">{sale.buyerUserId}</span>
                </span>
              )}
              <span>
                Sale price:{' '}
                <span className="font-medium text-foreground">${sale.salePrice.toFixed(2)}</span>{' '}
                ({sale.quantity} × ${sale.salePrice.toFixed(2)})
              </span>
              {sale.sku && (
                <span>
                  SKU: <span className="font-medium text-foreground">{sale.sku}</span>
                </span>
              )}
              {sale.orderStatus && (
                <span>
                  Status: <span className="font-medium text-foreground">{sale.orderStatus}</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground italic">
              Bid &amp; offer details aren&apos;t available from eBay for completed listings, so only
              the final sale is shown.
            </p>
          </li>
        </ol>
      )
    }
    return (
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
                    ? 'bg-green-500'
                    : entry.decision === 'decline'
                    ? 'bg-red-500'
                    : entry.decision === 'counter'
                    ? 'bg-blue-500'
                    : 'bg-muted-foreground/40'
                }`}
                aria-hidden="true"
              />
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-foreground">{describeHistoryEntry(entry)}</p>
                {entry.createdAt && (
                  <p className="text-[11px] text-muted-foreground whitespace-nowrap">
                    {format(new Date(entry.createdAt), 'MMM d, yyyy h:mm a')}
                  </p>
                )}
              </div>
              <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                {entry.buyerHandle && (
                  <span>
                    Buyer: <span className="font-medium text-foreground">{entry.buyerHandle}</span>
                  </span>
                )}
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
                    <span className="font-medium text-foreground">${counter.toFixed(2)}</span>
                  </span>
                )}
                {entry.ruleName && (
                  <span>
                    Rule: <span className="font-medium text-foreground">{entry.ruleName}</span>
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
              {entry.buyerMessage && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">Buyer:</span> &ldquo;{entry.buyerMessage}&rdquo;
                </p>
              )}
              {entry.sellerMessage && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">You:</span> &ldquo;{entry.sellerMessage}&rdquo;
                </p>
              )}
              {failed && <p className="mt-0.5 text-[11px] text-red-600">Failed: {entry.apiError}</p>}
            </li>
          )
        })}
      </ol>
    )
  }

  const fetchSales = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const result = await getEbaySales()
      
      if (result.success) {
        // Detect new sales (not on first load)
        if (!isFirstLoad.current) {
          const newIds = new Set<string>()
          
          result.sales.forEach(sale => {
            if (!previousSaleIds.current.has(sale.transactionId)) {
              newIds.add(sale.transactionId)
            }
          })
          
          if (newIds.size > 0) {
            setNewSaleIds(newIds)
            // Play notification sound for new sales
            try {
              const audio = new Audio('/notification.mp3')
              audio.volume = 0.5
              audio.play().catch(() => {})
            } catch {}
            
            // Clear "new" highlight after 10 seconds
            setTimeout(() => {
              setNewSaleIds(new Set())
            }, 10000)
          }
          
          previousSaleIds.current = new Set(result.sales.map(s => s.transactionId))
        } else {
          previousSaleIds.current = new Set(result.sales.map(s => s.transactionId))
          isFirstLoad.current = false
        }
        
        setSales(result.sales)
        setTotalTracked(result.totalCount)
        setLastUpdated(new Date())
      } else {
        setError(result.error || 'Failed to fetch sales')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
      setHasFetched(true)
    }
  }, [])

  useEffect(() => {
    fetchSales()
  }, [fetchSales])

  // Auto-refresh every 30 seconds
  useEffect(() => {
    if (!autoRefresh) return
    
    const interval = setInterval(() => {
      fetchSales()
    }, 30000)
    
    return () => clearInterval(interval)
  }, [autoRefresh, fetchSales])

  // Pagination calculations
  const totalPages = Math.ceil(sales.length / itemsPerPage)
  const startIndex = (page - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedSales = sales.slice(startIndex, endIndex)
  const startItem = sales.length > 0 ? startIndex + 1 : 0
  const endItem = Math.min(endIndex, sales.length)

  const handleItemsPerPageChange = (value: string) => {
    setItemsPerPage(Number(value))
    setPage(1)
  }

  const getPageNumbers = () => {
    const pages: (number | string)[] = []
    const maxVisiblePages = 5
    
    if (totalPages <= maxVisiblePages) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else {
      if (page <= 3) {
        for (let i = 1; i <= 4; i++) pages.push(i)
        pages.push('...')
        pages.push(totalPages)
      } else if (page >= totalPages - 2) {
        pages.push(1)
        pages.push('...')
        for (let i = totalPages - 3; i <= totalPages; i++) pages.push(i)
      } else {
        pages.push(1)
        pages.push('...')
        for (let i = page - 1; i <= page + 1; i++) pages.push(i)
        pages.push('...')
        pages.push(totalPages)
      }
    }
    return pages
  }

  // Calculate total sales value
  const totalSalesValue = sales.reduce((sum, sale) => sum + (sale.salePrice * sale.quantity), 0)

  // Report stats to parent (badge shows total tracked sales).
  useEffect(() => {
    onStatsChange?.(totalTracked, totalSalesValue)
  }, [totalTracked, totalSalesValue, onStatsChange])

  if (!hasFetched) {
    return null
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-2 min-h-[28px]">
        {newSaleIds.size > 0 && (
          <Badge className="bg-red-500 animate-pulse flex items-center gap-1">
            <Bell className="h-3 w-3" />
            {newSaleIds.size} New!
          </Badge>
        )}
        {sales.length > 0 && (
          <span className="text-sm text-muted-foreground">
            Showing {sales.length} most recent
            {totalTracked > sales.length && ` of ${totalTracked.toLocaleString()} tracked`}
          </span>
        )}
        {sales.length === 0 && (
          <span className="text-sm text-muted-foreground">No recent sales</span>
        )}
      </div>
      
      {(error || sales.length > 0) && (
        <div>
          {error ? (
            <div className="text-center py-4 text-red-500">
              <p>{error}</p>
            </div>
          ) : (
            <>
            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 mb-2 pb-2 border-b">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span>Show</span>
                  <Select value={String(itemsPerPage)} onValueChange={handleItemsPerPageChange}>
                    <SelectTrigger className="w-[70px] h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="[&_[role=option]]:py-3 sm:[&_[role=option]]:py-1.5 [&_[role=option]_svg]:size-6 sm:[&_[role=option]_svg]:size-4">
                      <SelectItem value="10">10</SelectItem>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                  <span>per page</span>
                  <span className="ml-2">
                    Showing {startItem}-{endItem} of {sales.length}
                  </span>
                </div>
                
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage(1)}
                    disabled={page <= 1 || loading}
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1 || loading}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  
                  {getPageNumbers().map((pageNum, idx) => (
                    pageNum === '...' ? (
                      <span key={`ellipsis-${idx}`} className="px-2 text-muted-foreground">...</span>
                    ) : (
                      <Button
                        key={pageNum}
                        variant={page === pageNum ? "default" : "outline"}
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setPage(pageNum as number)}
                        disabled={loading}
                      >
                        {pageNum}
                      </Button>
                    )
                  ))}
                  
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages || loading}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setPage(totalPages)}
                    disabled={page >= totalPages || loading}
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                  
                  {/* View Mode Toggle */}
                  <div className="hidden lg:flex items-center gap-1 border rounded-lg p-1 ml-4">
                    <Button
                      variant={viewMode === 'card' ? 'default' : 'ghost'}
                      size="sm"
                      className="h-7 px-2"
                      onClick={() => setViewMode('card')}
                      title="Card View"
                    >
                      <LayoutGrid className="h-4 w-4" />
                    </Button>
                    <Button
                      variant={viewMode === 'table' ? 'default' : 'ghost'}
                      size="sm"
                      className="h-7 px-2"
                      onClick={() => setViewMode('table')}
                      title="Table View"
                    >
                      <Table2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                
                {/* View Mode Toggle - small tablet only (hidden on mobile) */}
                <div className="hidden sm:flex lg:hidden items-center gap-1 border rounded-lg p-1">
                  <Button
                    variant={viewMode === 'card' ? 'default' : 'ghost'}
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => setViewMode('card')}
                    title="Card View"
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </Button>
                  <Button
                    variant={viewMode === 'table' ? 'default' : 'ghost'}
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => setViewMode('table')}
                    title="Table View"
                  >
                    <Table2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
            
            {/* View Mode Toggle - when pagination is hidden (single page) */}
            {totalPages <= 1 && sales.length > 0 && (
              <div className="hidden sm:flex justify-end mb-2">
                <div className="flex items-center gap-1 border rounded-lg p-1">
                  <Button
                    variant={viewMode === 'card' ? 'default' : 'ghost'}
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => setViewMode('card')}
                    title="Card View"
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </Button>
                  <Button
                    variant={viewMode === 'table' ? 'default' : 'ghost'}
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => setViewMode('table')}
                    title="Table View"
                  >
                    <Table2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            {/* Card View */}
            {viewMode === 'card' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {paginatedSales.map((sale) => (
                  <div
                    key={sale.transactionId}
                    className={`flex flex-col p-4 border rounded-lg transition-all duration-500 ${
                      newSaleIds.has(sale.transactionId) 
                        ? 'bg-green-50 border-green-300 ring-2 ring-green-400 animate-pulse' 
                        : 'hover:bg-muted/50'
                    }`}
                  >
                    <div className="flex items-start gap-3 mb-3">
                      {sale.pictureUrl && (
                        <img
                          src={sale.pictureUrl}
                          alt={sale.title}
                          className="w-16 lg:w-24 h-auto object-contain rounded shrink-0"
                          onError={(e) => {
                            e.currentTarget.src = ''
                            e.currentTarget.className = 'hidden'
                          }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                            Sold
                          </Badge>
                        </div>
                        <a
                          href={`https://www.ebay.com/itm/${sale.itemId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-sm line-clamp-2 hover:text-primary hover:underline"
                          title={sale.title}
                        >
                          {sale.title}
                        </a>
                        {sale.sku && (
                          <p className="text-sm text-muted-foreground mt-0.5">
                            SKU: {sale.sku}
                          </p>
                        )}
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-lg font-bold text-green-600">
                        ${sale.salePrice.toFixed(2)}
                      </span>
                      {sale.quantity > 1 && (
                        <span className="text-sm text-muted-foreground">
                          x{sale.quantity}
                        </span>
                      )}
                    </div>
                    
                    <div className="flex flex-col gap-1 mt-auto text-xs text-muted-foreground">
                      {sale.buyerUserId && (
                        <span className="text-sm text-muted-foreground flex items-center gap-1">
                          <User className="h-3 w-3" />
                          {sale.buyerUserId}
                        </span>
                      )}
                      {sale.saleTime && (
                        <span className="text-sm text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Sold {format(new Date(sale.saleTime), 'MMM d, yyyy')}
                        </span>
                      )}
                    </div>

                    {/* Bid & offer history */}
                    <div className="mt-3 pt-3 border-t">
                      <button
                        type="button"
                        onClick={() => toggleHistory(sale.itemId)}
                        className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                        aria-expanded={openHistoryId === sale.itemId}
                      >
                        <History className="h-3.5 w-3.5" />
                        Bid &amp; offer history
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            openHistoryId === sale.itemId ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {openHistoryId === sale.itemId && (
                        <div className="mt-2">{renderHistory(sale)}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            
            {/* Table View */}
            {viewMode === 'table' && (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[50px]">Image</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-center">Qty</TableHead>
                      <TableHead>Buyer</TableHead>
                      <TableHead>Sale Time</TableHead>
                      <TableHead className="w-[120px] text-right">History</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedSales.map((sale) => (
                      <Fragment key={sale.transactionId}>
                      <TableRow 
                        className={newSaleIds.has(sale.transactionId) ? 'bg-green-50' : ''}
                      >
                        <TableCell>
                          {sale.pictureUrl && (
                            <img
                              src={sale.pictureUrl}
                              alt={sale.title}
                              className="w-10 h-10 object-contain rounded"
                              onError={(e) => {
                                e.currentTarget.src = ''
                                e.currentTarget.className = 'hidden'
                              }}
                            />
                          )}
                        </TableCell>
                        <TableCell>
                          <a
                            href={`https://www.ebay.com/itm/${sale.itemId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-sm hover:text-primary hover:underline line-clamp-1"
                            title={sale.title}
                          >
                            {sale.title}
                          </a>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{sale.sku || '-'}</TableCell>
                        <TableCell className="text-right font-bold text-green-600">${sale.salePrice.toFixed(2)}</TableCell>
                        <TableCell className="text-center">{sale.quantity}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{sale.buyerUserId || '-'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {sale.saleTime ? format(new Date(sale.saleTime), 'MMM d, yyyy') : '-'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => toggleHistory(sale.itemId)}
                            aria-expanded={openHistoryId === sale.itemId}
                          >
                            <History className="h-3.5 w-3.5 mr-1" />
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${
                                openHistoryId === sale.itemId ? 'rotate-180' : ''
                              }`}
                            />
                          </Button>
                        </TableCell>
                      </TableRow>
                      {openHistoryId === sale.itemId && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={8} className="bg-muted/20">
                            <div className="py-2">{renderHistory(sale)}</div>
                          </TableCell>
                        </TableRow>
                      )}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
        </div>
      )}
    </div>
  )
}
