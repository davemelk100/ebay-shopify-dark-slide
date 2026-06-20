'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { getShopifyProducts, type ShopifyProduct } from '@/app/actions/shopify'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ExternalLink, Package, AlertCircle, Search, X, Clock, LayoutGrid, Table2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { format } from 'date-fns'

export function ShopifyInventory() {
  const [products, setProducts] = useState<ShopifyProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filter states
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [stockFilter, setStockFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card')

  // Pagination states
  const [page, setPage] = useState(1)
  const [entriesPerPage, setEntriesPerPage] = useState(20)

  // Guard against React Strict Mode running the fetch effect twice (which would
  // append every page of products to state twice and show duplicates).
  const fetchingRef = useRef(false)

  async function fetchProducts() {
    if (fetchingRef.current) return
    fetchingRef.current = true
    setLoading(true)
    setError(null)
    setProducts([])

    try {
      // Render the first batch immediately so the user sees products right away,
      // then keep crawling the rest of the catalog in the background. We
      // accumulate later pages in a local buffer and flush to state once at the
      // end instead of calling setProducts on every batch — for large catalogs
      // that avoids re-rendering (and re-filtering) the entire growing list
      // dozens of times during load.
      let cursor: string | undefined = undefined
      let hasNextPage = true
      let firstPage = true
      const allProducts: ShopifyProduct[] = []

      while (hasNextPage) {
        const result = await getShopifyProducts(100, cursor)

        if (!result.success) {
          // Only surface an error if we have nothing to show yet.
          if (firstPage) {
            setError(result.error || 'Failed to fetch products')
          }
          break
        }

        allProducts.push(...result.products)

        if (firstPage) {
          // Show the first page and drop the loading skeleton right away.
          setProducts(result.products)
          setLoading(false)
          firstPage = false
        }

        hasNextPage = result.pageInfo?.hasNextPage ?? false
        cursor = result.pageInfo?.endCursor
      }

      // Single update with the full catalog (covers everything beyond the first
      // batch). No-op visually when there was only one page.
      if (allProducts.length > 0) {
        setProducts(allProducts)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
      fetchingRef.current = false
    }
  }

  useEffect(() => {
    fetchProducts()
  }, [])

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(price)

  const getPriceDisplay = (product: ShopifyProduct) => {
    if (product.variants.length === 0) return 'N/A'
    const prices = product.variants.map(v => Number(v.price))
    const low = Math.min(...prices)
    const high = Math.max(...prices)
    if (low === high) return formatPrice(low)
    return `${formatPrice(low)} - ${formatPrice(high)}`
  }

  // Filter products based on search and filters
  const filteredProducts = useMemo(() => {
    return products.filter(product => {
      if (searchQuery) {
        const query = searchQuery.toLowerCase()
        const matchesTitle = product.title.toLowerCase().includes(query)
        const matchesSku = product.variants.some(v => v.sku?.toLowerCase().includes(query))
        const matchesVendor = product.vendor?.toLowerCase().includes(query)
        if (!matchesTitle && !matchesSku && !matchesVendor) return false
      }

      if (statusFilter !== 'all' && product.status.toLowerCase() !== statusFilter) {
        return false
      }

      if (stockFilter !== 'all') {
        if (stockFilter === 'instock' && product.totalInventory <= 0) return false
        if (stockFilter === 'outofstock' && product.totalInventory > 0) return false
      }

      return true
    })
  }, [products, searchQuery, statusFilter, stockFilter])

  const clearFilters = () => {
    setSearchQuery('')
    setStatusFilter('all')
    setStockFilter('all')
  }

  const hasActiveFilters = searchQuery || statusFilter !== 'all' || stockFilter !== 'all'

  // Pagination (client-side over the filtered list)
  const totalCount = filteredProducts.length
  const totalPages = Math.max(1, Math.ceil(totalCount / entriesPerPage))

  // Reset to first page whenever the filtered set or page size changes so we
  // never end up stranded on a page that no longer exists.
  useEffect(() => {
    setPage(1)
  }, [searchQuery, statusFilter, stockFilter, entriesPerPage])

  const currentPage = Math.min(page, totalPages)
  const startItem = totalCount === 0 ? 0 : (currentPage - 1) * entriesPerPage + 1
  const endItem = Math.min(currentPage * entriesPerPage, totalCount)
  const paginatedProducts = filteredProducts.slice(
    (currentPage - 1) * entriesPerPage,
    currentPage * entriesPerPage,
  )

  const handleEntriesPerPageChange = (value: string) => {
    setEntriesPerPage(Number(value))
    setPage(1)
  }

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

  const getStatusBadge = (status: string, large = false) => {
    const size = large ? 'text-sm px-3 py-1' : 'text-xs h-5'
    switch (status.toLowerCase()) {
      case 'active':
        return <Badge variant="default" className={size}>Active</Badge>
      case 'draft':
        return <Badge variant="secondary" className={size}>Draft</Badge>
      case 'archived':
        return <Badge variant="outline" className={`${size} text-muted-foreground`}>Archived</Badge>
      default:
        return <Badge variant="outline" className={size}>{status}</Badge>
    }
  }

  const getAdminUrl = (product: ShopifyProduct) =>
    `https://${process.env.NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN?.replace('.myshopify.com', '')}.myshopify.com/admin/products/${product.id.split('/').pop()}`

  return (
    <div>
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 mb-4 pb-4 border-b">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by title, SKU, or vendor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9"
          />
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[140px] h-9">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>

        <Select value={stockFilter} onValueChange={setStockFilter}>
          <SelectTrigger className="w-full sm:w-[140px] h-9">
            <SelectValue placeholder="Stock" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Stock</SelectItem>
            <SelectItem value="instock">In Stock</SelectItem>
            <SelectItem value="outofstock">Out of Stock</SelectItem>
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
          Showing {filteredProducts.length} of {products.length} products loaded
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

        {loading && products.length === 0 ? (
          <div className="space-y-3">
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
        ) : filteredProducts.length === 0 && !error ? (
          <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
            <Package className="h-4 w-4 opacity-50" />
            {hasActiveFilters ? 'No products match your filters' : 'No products found in your Shopify store'}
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
                    Showing {startItem}-{endItem} of {totalCount}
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
                  Showing {startItem}-{endItem} of {totalCount}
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
                {paginatedProducts.map((product) => (
                  <div
                    key={product.id}
                    className="flex flex-col p-4 border rounded-lg hover:bg-muted/50 transition-colors text-left"
                  >
                    {product.imageUrl ? (
                      <img
                        src={product.imageUrl}
                        alt={product.imageAlt || product.title}
                        loading="lazy"
                        className="w-32 h-auto object-contain rounded mb-4"
                        onError={(e) => {
                          e.currentTarget.src = ''
                          e.currentTarget.className = 'hidden'
                        }}
                      />
                    ) : (
                      <div className="h-32 w-32 bg-muted rounded flex items-center justify-center mb-4">
                        <Package className="h-8 w-8 text-muted-foreground" />
                      </div>
                    )}

                    <a
                      href={getAdminUrl(product)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-xl leading-tight text-balance hover:text-primary hover:underline"
                      title={product.title}
                    >
                      {product.title}
                    </a>
                    <p className="text-sm text-muted-foreground mt-2">
                      SKU: {product.variants[0]?.sku || '-'}
                    </p>

                    <span className="text-2xl font-bold text-green-600 mt-3">
                      {getPriceDisplay(product)}
                    </span>
                    <span className={`text-sm mt-1 ${product.totalInventory <= 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                      Inventory: {product.totalInventory}
                    </span>
                    <span className="text-sm text-muted-foreground mt-0.5">
                      {product.variants.length} variant{product.variants.length === 1 ? '' : 's'}
                    </span>
                    {product.createdAt && (
                      <span className="text-sm text-muted-foreground flex items-center gap-1.5 mt-0.5">
                        <Clock className="h-4 w-4" />
                        Created {format(new Date(product.createdAt), 'MMM d, yyyy')}
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-2 mt-4">
                      {getStatusBadge(product.status, true)}
                      {product.productType && (
                        <Badge variant="outline" className="text-sm px-3 py-1 font-semibold">
                          {product.productType}
                        </Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Table View */}
            {viewMode === 'table' && (
              <>
                {/* Table (desktop / tablet) */}
                <div className="hidden md:block border rounded-lg overflow-hidden">
                  <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[50px]">Image</TableHead>
                      <TableHead>Product</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-center">Inventory</TableHead>
                      <TableHead className="text-center">Variants</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedProducts.map((product) => (
                      <TableRow key={product.id}>
                        <TableCell>
                          {product.imageUrl ? (
                            <img
                              src={product.imageUrl}
                              alt={product.imageAlt || product.title}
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
                            href={getAdminUrl(product)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-sm hover:text-primary hover:underline line-clamp-1"
                            title={product.title}
                          >
                            {product.title}
                          </a>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground font-mono">{product.variants[0]?.sku || '-'}</TableCell>
                        <TableCell className="text-right font-bold text-green-600">{getPriceDisplay(product)}</TableCell>
                        <TableCell className={`text-center ${product.totalInventory <= 0 ? 'text-destructive' : ''}`}>{product.totalInventory}</TableCell>
                        <TableCell className="text-center">{product.variants.length}</TableCell>
                        <TableCell>{getStatusBadge(product.status)}</TableCell>
                        <TableCell className="text-xs">{product.productType || '-'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {product.createdAt ? format(new Date(product.createdAt), 'MMM d, yyyy') : '-'}
                        </TableCell>
                        <TableCell>
                          <a
                            href={getAdminUrl(product)}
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

                {/* Card list (mobile) */}
                <div className="md:hidden flex flex-col gap-3">
                  {paginatedProducts.map((product) => (
                    <div key={product.id} className="border rounded-lg p-3">
                      <div className="flex items-start gap-3 mb-2">
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt={product.imageAlt || product.title}
                            loading="lazy"
                            className="w-12 h-12 object-contain rounded shrink-0"
                            onError={(e) => {
                              e.currentTarget.src = ''
                              e.currentTarget.className = 'hidden'
                            }}
                          />
                        ) : (
                          <div className="w-12 h-12 bg-muted rounded flex items-center justify-center shrink-0">
                            <Package className="h-5 w-5 text-muted-foreground" />
                          </div>
                        )}
                        <a
                          href={getAdminUrl(product)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-sm line-clamp-2 hover:text-primary hover:underline flex-1 min-w-0"
                          title={product.title}
                        >
                          {product.title}
                        </a>
                        <a
                          href={getAdminUrl(product)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0"
                          aria-label="Open in Shopify admin"
                        >
                          <ExternalLink className="h-4 w-4 text-muted-foreground" />
                        </a>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm text-left">
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">SKU</dt>
                          <dd className="font-mono text-xs break-all">{product.variants[0]?.sku || '-'}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Price</dt>
                          <dd className="font-bold text-green-600">{getPriceDisplay(product)}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Inventory</dt>
                          <dd className={product.totalInventory <= 0 ? 'text-destructive' : ''}>
                            {product.totalInventory}
                          </dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Variants</dt>
                          <dd>{product.variants.length}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Status</dt>
                          <dd>{getStatusBadge(product.status)}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Type</dt>
                          <dd className="break-words">{product.productType || '-'}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-xs text-muted-foreground">Created</dt>
                          <dd className="text-xs text-muted-foreground">
                            {product.createdAt ? format(new Date(product.createdAt), 'MMM d, yyyy') : '-'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Footer count */}
            <div className="flex items-center justify-between mt-4 pt-4 border-t">
              <p className="text-sm text-muted-foreground">
                {totalCount > 0
                  ? `Showing ${startItem}-${endItem} of ${totalCount} products`
                  : `Showing ${products.length} products`}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
