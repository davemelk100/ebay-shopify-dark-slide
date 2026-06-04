'use client'

import { useState, useEffect } from 'react'
import { getShopifyProducts, type ShopifyProduct } from '@/app/actions/shopify'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, RefreshCw, ExternalLink, Package, ShoppingBag, WifiOff, AlertTriangle, Clock } from 'lucide-react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    fetchProducts()
  }, [])

  const formatPrice = (price: string) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(parseFloat(price))
  }

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'active':
        return <Badge className="bg-green-500/10 text-green-600 border-green-500/20">Active</Badge>
      case 'draft':
        return <Badge variant="secondary">Draft</Badge>
      case 'archived':
        return <Badge variant="outline" className="text-muted-foreground">Archived</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const getLowestPrice = (product: ShopifyProduct) => {
    if (product.variants.length === 0) return null
    const prices = product.variants.map(v => parseFloat(v.price))
    return Math.min(...prices)
  }

  const getHighestPrice = (product: ShopifyProduct) => {
    if (product.variants.length === 0) return null
    const prices = product.variants.map(v => parseFloat(v.price))
    return Math.max(...prices)
  }

  const getPriceDisplay = (product: ShopifyProduct) => {
    const low = getLowestPrice(product)
    const high = getHighestPrice(product)
    
    if (low === null) return 'N/A'
    if (low === high) return formatPrice(low.toString())
    return `${formatPrice(low.toString())} - ${formatPrice(high.toString())}`
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-500/10">
              <ShoppingBag className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <CardTitle>Shopify Inventory</CardTitle>
              <CardDescription>
                Products from your Shopify store
              </CardDescription>
            </div>
          </div>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => fetchProducts()}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading && products.length === 0 ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="text-center py-12">
            {error.includes('timeout') || error.includes('connect') || error.includes('endpoint') || error.includes('not found') ? (
              <>
                <div className="p-3 rounded-full bg-orange-100 w-fit mx-auto mb-4">
                  <WifiOff className="h-6 w-6 text-orange-600" />
                </div>
                <p className="text-orange-600 font-medium mb-2">Connection Failed</p>
                <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">{error}</p>
              </>
            ) : error.includes('credentials') || error.includes('not configured') ? (
              <>
                <div className="p-3 rounded-full bg-yellow-100 w-fit mx-auto mb-4">
                  <AlertTriangle className="h-6 w-6 text-yellow-600" />
                </div>
                <p className="text-yellow-600 font-medium mb-2">Configuration Required</p>
                <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">{error}</p>
              </>
            ) : error.includes('authentication') || error.includes('401') || error.includes('403') ? (
              <>
                <div className="p-3 rounded-full bg-red-100 w-fit mx-auto mb-4">
                  <AlertTriangle className="h-6 w-6 text-red-600" />
                </div>
                <p className="text-red-600 font-medium mb-2">Authentication Failed</p>
                <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">{error}</p>
              </>
            ) : (
              <>
                <div className="p-3 rounded-full bg-destructive/10 w-fit mx-auto mb-4">
                  <Package className="h-6 w-6 text-destructive" />
                </div>
                <p className="text-destructive font-medium mb-2">Error fetching inventory</p>
                <p className="text-sm text-muted-foreground mb-4">{error}</p>
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => fetchProducts()}>
              Try Again
            </Button>
          </div>
        ) : products.length === 0 ? (
          <div className="text-center py-12">
            <div className="p-3 rounded-full bg-muted w-fit mx-auto mb-4">
              <Package className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-muted-foreground">No products found in your Shopify store</p>
          </div>
        ) : (
          <>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[80px]">Image</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Inventory</TableHead>
                    <TableHead className="text-right">Variants</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="w-[50px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => (
                    <TableRow key={product.id}>
                      <TableCell>
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt={product.imageAlt || product.title}
                            loading="lazy"
                            className="w-12 h-12 object-cover rounded-md"
                          />
                        ) : (
                          <div className="w-12 h-12 bg-muted rounded-md flex items-center justify-center">
                            <Package className="h-5 w-5 text-muted-foreground" />
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="max-w-[300px]">
                          <p className="font-medium truncate" title={product.title}>
                            {product.title}
                          </p>
                          {product.vendor && (
                            <p className="text-xs text-muted-foreground">{product.vendor}</p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-muted-foreground font-mono">
                          {product.variants[0]?.sku || '-'}
                        </span>
                      </TableCell>
                      <TableCell>{getStatusBadge(product.status)}</TableCell>
                      <TableCell>
                        <span className="text-sm text-muted-foreground">
                          {product.productType || '-'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {getPriceDisplay(product)}
                      </TableCell>
                      <TableCell className="text-right">
                        <span className={product.totalInventory <= 0 ? 'text-destructive' : ''}>
                          {product.totalInventory}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {product.variants.length}
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {format(new Date(product.createdAt), 'MMM d, yyyy')}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          asChild
                        >
                          <a
                            href={`https://${process.env.NEXT_PUBLIC_SHOPIFY_SHOP_DOMAIN?.replace('.myshopify.com', '')}.myshopify.com/admin/products/${product.id.split('/').pop()}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="View in Shopify"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            
            <div className="flex items-center justify-between mt-4">
              <p className="text-sm text-muted-foreground">
                Showing {products.length} products
              </p>
              <div className="flex gap-2">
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
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
