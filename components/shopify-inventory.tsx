'use client'

import { useState, useEffect, useMemo } from 'react'
import { getShopifyProducts, type ShopifyProduct } from '@/app/actions/shopify'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ExternalLink, Package, AlertCircle, Search, X, Clock, LayoutGrid, Table2, Loader2 } from 'lucide-react'
import { format } from 'date-fns'

export function ShopifyInventory() {
  const [products, setProducts] = useState<ShopifyProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pageInfo, setPageInfo] = useState<{
    hasNextPage: boolean
    hasPreviousPage: boolean
    endCursor?: string
  } | null>(null)

  // Filter states
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [stockFilter, setStockFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card')

  async function fetchProducts(after?: string, append = false) {
    if (append) {
      setLoadingMore(true)
    } else {
      setLoading(true)
    }
    setError(null)

    try {
      const result = await getShopifyProducts(20, after)

      if (result.success) {
        if (append) {
          setProducts(prev => [...prev, ...result.products])
        } else {
          setProducts(result.products)
        }
        setPageInfo(result.pageInfo || null)
      } else {
        setError(result.error || 'Failed to fetch products')
        if (!append) setProducts([])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
      if (!append) setProducts([])
    } finally {
      setLoading(false)
      setLoadingMore(false)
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

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'active':
        return <Badge variant="default" className="text-xs h-5">Active</Badge>
      case 'draft':
        return <Badge variant="secondary" className="text-xs h-5">Draft</Badge>
      case 'archived':
        return <Badge variant="outline" className="text-xs h-5 text-muted-foreground">Archived</Badge>
      default:
        return <Badge variant="outline" className="text-xs h-5">{status}</Badge>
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
          <SelectTrigger className="w-[140px] h-9">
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
          <SelectTrigger className="w-[140px] h-9">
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

        {/* View Mode Toggle */}
        <div className="flex items-center gap-1 border rounded-lg p-1 ml-auto">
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
            {/* Card View */}
            {viewMode === 'card' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredProducts.map((product) => (
                  <div
                    key={product.id}
                    className="flex flex-col p-4 border rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex items-start gap-3 mb-3">
                      {product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.imageAlt || product.title}
                          loading="lazy"
                          className="w-16 lg:w-24 h-auto object-contain rounded shrink-0"
                          onError={(e) => {
                            e.currentTarget.src = ''
                            e.currentTarget.className = 'hidden'
                          }}
                        />
                      ) : (
                        <div className="h-16 w-16 lg:h-24 lg:w-24 bg-muted rounded flex items-center justify-center shrink-0">
                          <Package className="h-6 w-6 lg:h-8 lg:w-8 text-muted-foreground" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <a
                          href={getAdminUrl(product)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-sm line-clamp-2 hover:text-primary hover:underline"
                          title={product.title}
                        >
                          {product.title}
                        </a>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          SKU: {product.variants[0]?.sku || '-'}
                        </p>
                        <div className="flex flex-col mt-1">
                          <span className="text-lg font-bold text-green-600">
                            {getPriceDisplay(product)}
                          </span>
                          <span className={`text-xs ${product.totalInventory <= 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                            Inventory: {product.totalInventory}
                          </span>
                          <span className="text-xs text-muted-foreground mt-0.5">
                            {product.variants.length} variant{product.variants.length === 1 ? '' : 's'}
                          </span>
                          {product.createdAt && (
                            <span className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                              <Clock className="h-3 w-3" />
                              Created {format(new Date(product.createdAt), 'MMM d, yyyy')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 mt-auto">
                      {getStatusBadge(product.status)}
                      {product.productType && (
                        <Badge variant="outline" className="text-xs h-5">
                          {product.productType}
                        </Badge>
                      )}
                      <a
                        href={getAdminUrl(product)}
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
                    {filteredProducts.map((product) => (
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
                  {filteredProducts.map((product) => (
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
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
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

            {/* Pagination */}
            <div className="flex items-center justify-between mt-4 pt-4 border-t">
              <p className="text-sm text-muted-foreground">
                Showing {products.length} products
              </p>
              {pageInfo?.hasNextPage && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loading || loadingMore}
                  onClick={() => fetchProducts(pageInfo.endCursor, true)}
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    'Load More'
                  )}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
