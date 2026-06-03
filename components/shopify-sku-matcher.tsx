'use client'

import { useState } from 'react'
import { findShopifyProductBySku, type ShopifyProduct } from '@/app/actions/shopify'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Loader2, Search, Package, ExternalLink, Clock } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

export function ShopifySkuMatcher() {
  const [sku, setSku] = useState('')
  const [loading, setLoading] = useState(false)
  const [product, setProduct] = useState<ShopifyProduct | null>(null)
  const [searched, setSearched] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSearch() {
    if (!sku.trim()) return
    
    setLoading(true)
    setError(null)
    setSearched(true)
    
    try {
      const result = await findShopifyProductBySku(sku.trim())
      
      if (result.success) {
        setProduct(result.product || null)
      } else {
        setError(result.error || 'Failed to search')
        setProduct(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
      setProduct(null)
    } finally {
      setLoading(false)
    }
  }

  const matchingVariant = product?.variants.find(v => v.sku === sku.trim())

  return (
    <Card className="mb-6">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">Find Shopify Product by eBay SKU</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex gap-2 mb-4">
          <Input
            placeholder="Enter eBay SKU..."
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            className="max-w-xs"
          />
          <Button onClick={handleSearch} disabled={loading || !sku.trim()}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span className="ml-2">Search</span>
          </Button>
        </div>

        {error && (
          <p className="text-sm text-destructive mb-4">{error}</p>
        )}

        {searched && !loading && !error && !product && (
          <p className="text-sm text-muted-foreground">No active Shopify product found with SKU: {sku}</p>
        )}

        {product && (
          <div className="flex items-start gap-4 p-4 border rounded-lg bg-muted/30">
            {product.imageUrl ? (
              <img
                src={product.imageUrl}
                alt={product.imageAlt || product.title}
                className="w-20 h-20 object-cover rounded-md shrink-0"
              />
            ) : (
              <div className="w-20 h-20 bg-muted rounded-md flex items-center justify-center shrink-0">
                <Package className="h-8 w-8 text-muted-foreground" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                  {product.status}
                </Badge>
                <Badge variant="secondary">{product.productType || 'No type'}</Badge>
              </div>
              <h4 className="font-medium text-sm line-clamp-2 mb-1">{product.title}</h4>
              {matchingVariant && (
                <div className="text-sm text-muted-foreground mb-1">
                  <span className="font-medium">Variant:</span> {matchingVariant.title} | 
                  <span className="font-medium ml-2">SKU:</span> {matchingVariant.sku} | 
                  <span className="font-medium ml-2">Price:</span> ${matchingVariant.price.toFixed(2)} | 
                  <span className="font-medium ml-2">Stock:</span> {matchingVariant.inventoryQuantity}
                </div>
              )}
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Created {formatDistanceToNow(new Date(product.createdAt), { addSuffix: true })}
                </span>
                <span>Total Inventory: {product.totalInventory}</span>
              </div>
              <a
                href={`https://admin.shopify.com/store/${product.handle}/products/${product.id.split('/').pop()}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline mt-2"
              >
                <ExternalLink className="h-3 w-3" />
                View in Shopify
              </a>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
