'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { getEbaySales, type EbaySale } from '@/app/actions/ebay'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { RefreshCw, Clock, DollarSign, User, ShoppingCart, Bell, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Package } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function EbaySales() {
  const [sales, setSales] = useState<EbaySale[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [newSaleIds, setNewSaleIds] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(9)
  const previousSaleIds = useRef<Set<string>>(new Set())
  const isFirstLoad = useRef(true)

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
        setLastUpdated(new Date())
      } else {
        setError(result.error || 'Failed to fetch sales')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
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

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <svg className="h-6 w-auto" viewBox="0 0 300 120" xmlns="http://www.w3.org/2000/svg">
              <text x="0" y="85" fontFamily="Arial, sans-serif" fontWeight="bold" fontSize="90">
                <tspan fill="#E53238">e</tspan>
                <tspan fill="#0064D2">b</tspan>
                <tspan fill="#F5AF02">a</tspan>
                <tspan fill="#86B817">y</tspan>
              </text>
            </svg>
            Recent Sales
            {newSaleIds.size > 0 && (
              <Badge className="ml-2 bg-red-500 animate-pulse flex items-center gap-1">
                <Bell className="h-3 w-3" />
                {newSaleIds.size} New!
              </Badge>
            )}
            {sales.length > 0 && (
              <Badge className="ml-2 bg-green-500">
                {sales.length} Sales (${totalSalesValue.toFixed(2)})
              </Badge>
            )}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAutoRefresh(!autoRefresh)}
              className={autoRefresh ? 'bg-green-50' : ''}
            >
              {autoRefresh ? 'Auto-refresh ON' : 'Auto-refresh OFF'}
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => fetchSales()}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>
        {lastUpdated && (
          <p className="text-xs text-muted-foreground mt-1">
            Last updated: {formatDistanceToNow(lastUpdated, { addSuffix: true })}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="text-center py-8 text-red-500">
            <p>{error}</p>
            <Button variant="outline" size="sm" onClick={() => fetchSales()} className="mt-2">
              Retry
            </Button>
          </div>
        ) : loading && sales.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <RefreshCw className="h-8 w-8 mx-auto mb-2 animate-spin" />
            <p>Loading recent sales...</p>
          </div>
        ) : sales.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <ShoppingCart className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>No recent sales found</p>
            <p className="text-sm">Sales from the last 30 days will appear here</p>
          </div>
        ) : (
          <>
            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4 pb-4 border-b">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span>Show</span>
                  <Select value={String(itemsPerPage)} onValueChange={handleItemsPerPageChange}>
                    <SelectTrigger className="w-[70px] h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="6">6</SelectItem>
                      <SelectItem value="9">9</SelectItem>
                      <SelectItem value="12">12</SelectItem>
                      <SelectItem value="24">24</SelectItem>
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
                </div>
              </div>
            )}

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
                    {sale.pictureUrl ? (
                      <img
                        src={sale.pictureUrl}
                        alt={sale.title}
                        className="h-16 w-16 object-cover rounded shrink-0"
                        onError={(e) => {
                          e.currentTarget.src = ''
                          e.currentTarget.className = 'hidden'
                        }}
                      />
                    ) : (
                      <div className="h-16 w-16 bg-muted rounded flex items-center justify-center shrink-0">
                        <Package className="h-6 w-6 text-muted-foreground" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                          Sold
                        </Badge>
                      </div>
                      <h4 className="font-medium text-sm line-clamp-2" title={sale.title}>
                        {sale.title}
                      </h4>
                      {sale.sku && (
                        <p className="text-xs text-muted-foreground mt-0.5">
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
                      <span className="flex items-center gap-1">
                        <User className="h-3 w-3" />
                        {sale.buyerUserId}
                      </span>
                    )}
                    {sale.saleTime && (
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDistanceToNow(new Date(sale.saleTime), { addSuffix: true })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
