'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { RefreshCw, ExternalLink, Eye, Package, AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { getEbayInventory, type EbayListing } from '@/app/actions/ebay'

interface EbayInventoryProps {
  className?: string
}

export function EbayInventory({ className }: EbayInventoryProps) {
  const [items, setItems] = useState<EbayListing[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [entriesPerPage, setEntriesPerPage] = useState(25)

  const fetchInventory = async (pageNum: number) => {
    setLoading(true)
    setError(null)
    
    try {
      const result = await getEbayInventory(pageNum, entriesPerPage)
      
      if (result.success) {
        setItems(result.items)
        setTotalCount(result.totalCount)
      } else {
        setError(result.error || 'Failed to fetch inventory')
        setItems([])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchInventory(page)
  }, [page, entriesPerPage])

  const totalPages = Math.ceil(totalCount / entriesPerPage)
  const startItem = (page - 1) * entriesPerPage + 1
  const endItem = Math.min(page * entriesPerPage, totalCount)

  const handleEntriesPerPageChange = (value: string) => {
    setEntriesPerPage(Number(value))
    setPage(1) // Reset to first page when changing page size
  }

  // Generate page numbers to show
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

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <svg className="h-6 w-auto" viewBox="0 0 300 120" xmlns="http://www.w3.org/2000/svg">
                <text x="0" y="85" fontFamily="Arial, sans-serif" fontWeight="bold" fontSize="90">
                  <tspan fill="#E53238">e</tspan>
                  <tspan fill="#0064D2">b</tspan>
                  <tspan fill="#F5AF02">a</tspan>
                  <tspan fill="#86B817">y</tspan>
                </text>
              </svg>
              Inventory
            </CardTitle>
            <CardDescription>
              {loading ? 'Loading...' : `${totalCount} active listings`}
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchInventory(page)}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && (
          <Alert variant="destructive" className="mb-4">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Error fetching inventory</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-3 border rounded-lg">
                <Skeleton className="h-16 w-16 rounded" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="h-8 w-20" />
              </div>
            ))}
          </div>
        ) : items.length === 0 && !error ? (
          <div className="text-center py-8 text-muted-foreground">
            <Package className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>No active listings found</p>
            <p className="text-sm">Your eBay inventory will appear here</p>
          </div>
        ) : (
          <>
            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4 pb-4 border-b">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span>Show</span>
                  <Select value={String(entriesPerPage)} onValueChange={handleEntriesPerPageChange}>
                    <SelectTrigger className="w-[70px] h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10</SelectItem>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                  <span>per page</span>
                  <span className="ml-2">
                    Showing {startItem}-{endItem} of {totalCount}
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
              {items.map((item) => (
                <div
                  key={item.itemId}
                  className="flex flex-col p-4 border rounded-lg hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-start gap-3 mb-3">
                    {item.pictureUrl ? (
                      <img
                        src={item.pictureUrl}
                        alt={item.title}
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
                      <h4 className="font-medium text-sm line-clamp-2" title={item.title}>
                        {item.title}
                      </h4>
                      {item.sku && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          SKU: {item.sku}
                        </p>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-lg font-bold text-green-600">
                      ${item.currentPrice.toFixed(2)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      Qty: {item.quantity - item.quantitySold} / {item.quantity}
                    </span>
                  </div>
                  
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3">
                    <span className="flex items-center gap-1">
                      <Eye className="h-3 w-3" />
                      {item.watchCount} watching
                    </span>
                  </div>
                  
                  <div className="flex items-center gap-2 mt-auto">
                    {item.bestOfferEnabled ? (
                      <Badge variant="default" className="text-xs h-5">
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                        Best Offer
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs h-5">
                        No Best Offer
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-xs h-5">
                      {item.listingType}
                    </Badge>
                    <a
                      href={item.viewItemUrl || `https://www.ebay.com/itm/${item.itemId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto"
                    >
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                        <ExternalLink className="h-4 w-4" />
                      </Button>
                    </a>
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
