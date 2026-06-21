'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { ExternalLink, Eye, Package, AlertCircle, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search, X, Clock, CheckCircle2, LayoutGrid, Table2 } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { getEbayInventory, getAllEbayInventory, type EbayListing } from '@/app/actions/ebay'
import { format } from 'date-fns'

interface EbayInventoryProps {
  className?: string
  onCountChange?: (count: number) => void
}

// Module-level client cache so the inventory isn't refetched every time the
// eBay tab is revisited (the tab unmounts on switch). Persists for the lifetime
// of the page session; a full reload clears it naturally.
let cachedItems: EbayListing[] | null = null
let cachedTotalCount = 0

export function EbayInventory({ className, onCountChange }: EbayInventoryProps) {
  const [items, setItems] = useState<EbayListing[]>(cachedItems ?? [])
  const [totalCount, setTotalCount] = useState(cachedTotalCount)
  // If we already loaded earlier this session, show it immediately instead of
  // flashing the loading skeleton again.
  const [loading, setLoading] = useState(cachedItems === null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [entriesPerPage, setEntriesPerPage] = useState(20)
  
  // Filter states
  const [searchQuery, setSearchQuery] = useState('')
  const [listingTypeFilter, setListingTypeFilter] = useState<string>('all')
  const [bestOfferFilter, setBestOfferFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card')

  // Guard against React Strict Mode running the fetch effect twice.
  const fetchingRef = useRef(false)

  const fetchInventory = async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    setLoading(true)
    setError(null)

    try {
      // 1) Pull a small first batch (10) and show it immediately so the page
      //    renders fast instead of waiting for the entire inventory.
      const PREVIEW_SIZE = 10
      const preview = await getEbayInventory(1, PREVIEW_SIZE)

      if (!preview.success) {
        setError(preview.error || 'Failed to fetch inventory')
        setItems([])
        return
      }

      setItems(preview.items)
      setTotalCount(preview.totalCount)
      setLoading(false)

      // 2) Background-load the full inventory in a SINGLE server action (it
      //    pages server-side), then replace the list. Crawling on the server
      //    avoids many serialized client->server round trips that would
      //    otherwise saturate the request queue and delay this (and other
      //    pages') initial render.
      if (preview.totalCount > preview.items.length) {
        setLoadingMore(true)
        const all = await getAllEbayInventory()
        if (all.success && all.items.length > 0) {
          setItems(all.items)
          setTotalCount(all.totalCount)
          cachedItems = all.items
          cachedTotalCount = all.totalCount
        }
      } else {
        // Preview already contained the full inventory.
        cachedItems = preview.items
        cachedTotalCount = preview.totalCount
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
      setItems([])
    } finally {
      setLoading(false)
      setLoadingMore(false)
      fetchingRef.current = false
    }
  }

  useEffect(() => {
    // Already loaded this session — reuse the cached inventory, no refetch.
    if (cachedItems !== null) return
    fetchInventory()
  }, [])

  // Report count to parent
  useEffect(() => {
    onCountChange?.(totalCount)
  }, [totalCount, onCountChange])

  // Filter items based on search and filters
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      // Only show active/pending listings (exclude ended, completed, archived, etc.)
      const status = (item.listingStatus || 'Active').toLowerCase()
      if (status !== 'active' && status !== 'pending') return false

      // Search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase()
        const matchesTitle = item.title.toLowerCase().includes(query)
        const matchesSku = item.sku?.toLowerCase().includes(query)
        const matchesItemId = item.itemId.toLowerCase().includes(query)
        if (!matchesTitle && !matchesSku && !matchesItemId) return false
      }
      
      // Listing type filter
      if (listingTypeFilter !== 'all') {
        if (listingTypeFilter === 'fixedprice' && item.listingType !== 'FixedPriceItem') return false
        if (listingTypeFilter === 'auction' && !['Chinese', 'Auction'].includes(item.listingType)) return false
      }
      
      // Best offer filter
      if (bestOfferFilter !== 'all') {
        if (bestOfferFilter === 'enabled' && !item.bestOfferEnabled) return false
        if (bestOfferFilter === 'disabled' && item.bestOfferEnabled) return false
      }
      
      return true
    })
  }, [items, searchQuery, listingTypeFilter, bestOfferFilter])

  const clearFilters = () => {
    setSearchQuery('')
    setListingTypeFilter('all')
    setBestOfferFilter('all')
  }

  const hasActiveFilters = searchQuery || listingTypeFilter !== 'all' || bestOfferFilter !== 'all'

  // Client-side pagination over the (background-loaded) filtered list.
  const filteredCount = filteredItems.length
  const totalPages = Math.max(1, Math.ceil(filteredCount / entriesPerPage))
  const currentPage = Math.min(page, totalPages)
  const startItem = filteredCount === 0 ? 0 : (currentPage - 1) * entriesPerPage + 1
  const endItem = Math.min(currentPage * entriesPerPage, filteredCount)
  const paginatedItems = filteredItems.slice(
    (currentPage - 1) * entriesPerPage,
    currentPage * entriesPerPage,
  )

  // Reset to the first page whenever filters or page size change.
  useEffect(() => {
    setPage(1)
  }, [searchQuery, listingTypeFilter, bestOfferFilter, entriesPerPage])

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
      if (currentPage <= 3) {
        for (let i = 1; i <= 4; i++) pages.push(i)
        pages.push('...')
        pages.push(totalPages)
      } else if (currentPage >= totalPages - 2) {
        pages.push(1)
        pages.push('...')
        for (let i = totalPages - 3; i <= totalPages; i++) pages.push(i)
      } else {
        pages.push(1)
        pages.push('...')
        for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i)
        pages.push('...')
        pages.push(totalPages)
      }
    }
    return pages
  }

  return (
    <div className={className}>
      
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 mb-2 pb-4 border-b">
        <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by title, SKU, or item ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 font-light placeholder:font-light"
          />
        </div>
        
        <Select value={listingTypeFilter} onValueChange={setListingTypeFilter}>
          <SelectTrigger className="w-full sm:w-[140px] h-9">
            <SelectValue placeholder="Listing Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="fixedprice">Fixed Price</SelectItem>
            <SelectItem value="auction">Auction</SelectItem>
          </SelectContent>
        </Select>
        
        <Select value={bestOfferFilter} onValueChange={setBestOfferFilter}>
          <SelectTrigger className="w-full sm:w-[140px] h-9">
            <SelectValue placeholder="Best Offer" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Offers</SelectItem>
            <SelectItem value="enabled">Best Offer On</SelectItem>
            <SelectItem value="disabled">Best Offer Off</SelectItem>
          </SelectContent>
        </Select>
        
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9">
            <X className="h-4 w-4 mr-1" />
            Clear
          </Button>
        )}
        
        {/* View Mode Toggle (hidden on mobile; card view is forced there) */}
        <div className="hidden sm:flex items-center gap-1 border rounded-lg p-1 ml-auto">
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
      
      {/* Filter results count */}
      {hasActiveFilters && !loading && (
        <div className="text-sm text-muted-foreground mb-4">
          Showing {filteredItems.length} of {items.length} items
        </div>
      )}
      
      <div>
        {error && (
          <Alert variant="destructive" className="mb-4">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Error fetching inventory</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="space-y-3">
            <div className="flex flex-col items-center justify-center gap-3 py-12">
              <img
                src="/loading-spinner.png"
                alt="Loading"
                className="h-12 w-12 animate-spin [animation-duration:1s]"
              />
              <p className="text-sm text-muted-foreground">Fetching eBay data...</p>
            </div>
            {[...Array(3)].map((_, i) => (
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
        ) : filteredItems.length === 0 && !error ? (
          <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
            <Package className="h-4 w-4 opacity-50" />
            {hasActiveFilters ? 'No items match your filters' : 'No active listings'}
          </div>
        ) : (
          <>
            {totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4 pb-4 border-b">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  <span>Show</span>
                  <Select value={String(entriesPerPage)} onValueChange={handleEntriesPerPageChange}>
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
                  <span className="hidden sm:inline sm:ml-2">
                    Showing {startItem}-{endItem} of {filteredCount}
                  </span>
                </div>
                
                {/* Mobile paginator: compact Prev / Page X of Y / Next */}
                <div className="flex sm:hidden items-center justify-between gap-2 w-full">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-11 w-11 rounded-full shrink-0"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                  <span className="text-sm text-muted-foreground whitespace-nowrap px-1">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-11 w-11 rounded-full shrink-0"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages}
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                </div>

                {/* Mobile-only count, below the paginator button row */}
                <span className="sm:hidden w-full text-center text-sm text-muted-foreground">
                  Showing {startItem}-{endItem} of {filteredCount}
                </span>

                {/* Desktop paginator: full controls with page numbers */}
                <div className="hidden sm:flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 rounded-full shadow-md"
                    onClick={() => setPage(1)}
                    disabled={currentPage <= 1}
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 rounded-full shadow-md"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  
                  {getPageNumbers().map((pageNum, idx) => (
                    pageNum === '...' ? (
                      <span key={`ellipsis-${idx}`} className="px-2 text-muted-foreground">...</span>
                    ) : (
                      <Button
                        key={pageNum}
                        variant={currentPage === pageNum ? "default" : "outline"}
                        size="icon"
                        className="h-9 w-9 rounded-full shadow-md"
                        onClick={() => setPage(pageNum as number)}
                      >
                        {pageNum}
                      </Button>
                    )
                  ))}
                  
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 rounded-full shadow-md"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 rounded-full shadow-md"
                    onClick={() => setPage(totalPages)}
                    disabled={currentPage >= totalPages}
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            {/* Card View */}
            {viewMode === 'card' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {paginatedItems.map((item) => (
                  <div
                    key={item.itemId}
                    className="flex flex-col p-4 border rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start gap-3 mb-3 text-left">
                      {item.pictureUrl ? (
                        <img
                          src={item.pictureUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-32 sm:w-16 lg:w-24 h-auto object-contain rounded shrink-0"
                          onError={(e) => {
                            e.currentTarget.src = ''
                            e.currentTarget.className = 'hidden'
                          }}
                        />
                      ) : (
                        <div className="h-32 w-32 sm:h-16 sm:w-16 lg:h-24 lg:w-24 bg-muted rounded flex items-center justify-center shrink-0">
                          <Package className="h-8 w-8 sm:h-6 sm:w-6 lg:h-8 lg:w-8 text-muted-foreground" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <a
                          href={`https://www.ebay.com/itm/${item.itemId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-lg leading-tight sm:font-medium sm:text-sm line-clamp-2 hover:text-primary hover:underline"
                          title={item.title}
                        >
                          {item.title}
                        </a>
                        <p className="text-sm text-muted-foreground mt-1 sm:mt-0.5">
                          SKU: {item.sku || item.itemId}
                        </p>
                        <div className="flex flex-col mt-2 sm:mt-1">
                          <span className="text-2xl sm:text-lg font-bold text-green-600">
                            ${item.currentPrice.toFixed(2)}
                          </span>
                          <span className="text-sm text-muted-foreground mt-1 sm:mt-0">
                            Qty: {item.quantity - item.quantitySold} / {item.quantity}
                          </span>
                          <span className="text-sm text-muted-foreground flex items-center gap-1.5 sm:gap-1 mt-0.5">
                            <Eye className="h-4 w-4 sm:h-3 sm:w-3" />
                            {item.watchCount} watching
                          </span>
                          {item.startTime && (
                            <span className="text-sm text-muted-foreground flex items-center gap-1.5 sm:gap-1 mt-0.5">
                              <Clock className="h-4 w-4 sm:h-3 sm:w-3" />
                              Listed {format(new Date(item.startTime), 'MMM d, yyyy')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex flex-wrap items-center gap-2 mt-4 sm:mt-auto">
                      {item.bestOfferEnabled && (
                        <Badge variant="default" className="text-sm px-3 py-1 sm:text-xs sm:px-2.5 sm:py-0.5 sm:h-5">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Best Offer
                        </Badge>
                      )}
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
                      <TableHead className="text-center">Watching</TableHead>
                      <TableHead>Best Offer</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Listed</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedItems.map((item) => (
                      <TableRow key={item.itemId}>
                        <TableCell>
                          {item.pictureUrl ? (
                            <img
                              src={item.pictureUrl}
                              alt={item.title}
                              loading="lazy"
                              className="w-10 h-10 object-contain rounded"
                              onError={(e) => {
                                e.currentTarget.src = ''
                                e.currentTarget.className = 'hidden'
                              }}
                            />
                          ) : (
                            <div className="w-10 h-10 bg-muted rounded flex items-center justify-center">
                              <Package className="h-4 w-4 text-muted-foreground" />
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <a
                            href={`https://www.ebay.com/itm/${item.itemId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-sm hover:text-primary hover:underline line-clamp-1"
                            title={item.title}
                          >
                            {item.title}
                          </a>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{item.sku || item.itemId}</TableCell>
                        <TableCell className="text-right font-bold text-green-600">${item.currentPrice.toFixed(2)}</TableCell>
                        <TableCell className="text-center">{item.quantity - item.quantitySold} / {item.quantity}</TableCell>
                        <TableCell className="text-center">{item.watchCount}</TableCell>
                        <TableCell>
                          {item.bestOfferEnabled ? (
                            <Badge variant="default" className="text-xs h-5">On</Badge>
                          ) : (
                            <Badge variant="secondary" className="text-xs h-5">Off</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">{item.listingType}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {item.startTime ? format(new Date(item.startTime), 'MMM d, yyyy') : '-'}
                        </TableCell>
                        <TableCell>
                          <a
                            href={item.viewItemUrl || `https://www.ebay.com/itm/${item.itemId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                              <ExternalLink className="h-4 w-4" />
                            </Button>
                          </a>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
