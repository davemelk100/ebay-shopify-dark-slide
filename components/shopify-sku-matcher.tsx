'use client'

import { useState, useEffect } from 'react'
import { findShopifyProductBySku, type ShopifyProduct } from '@/app/actions/shopify'
import { getEbayInventory } from '@/app/actions/ebay'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Loader2, Package, ExternalLink, Clock, RefreshCw } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

interface MatchedProduct {
  ebaySku: string
  shopifyProduct: ShopifyProduct
}

export function ShopifySkuMatcher() {
  const [loading, setLoading] = useState(true)
  const [matchedProducts, setMatchedProducts] = useState<MatchedProduct[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  async function fetchMatches() {
    setLoading(true)
    setError(null)
    
    try {
      // Get eBay inventory to extract SKUs
      console.log('[v0] SKU Matcher: Fetching eBay inventory...')
      const ebayResult = await getEbayInventory(1, 100)
      console.log('[v0] SKU Matcher: eBay result:', ebayResult.success, 'listings:', ebayResult.listings?.length)
      
      if (!ebayResult.success) {
        setError(ebayResult.error || 'Failed to fetch eBay inventory')
        setLoading(false)
        return
      }
      
      if (!ebayResult.listings || ebayResult.listings.length === 0) {
        setError('No eBay listings found')
        setLoading(false)
        return
      }
      
      // Get unique SKUs from eBay listings
      const skus = [...new Set(
        ebayResult.listings
          .filter(listing => listing.sku)
          .map(listing => listing.sku as string)
      )].slice(0, 20) // Limit to first 20 unique SKUs to avoid too many API calls
      
      console.log('[v0] SKU Matcher: Found', skus.length, 'unique SKUs:', skus.slice(0, 5))
      
      if (skus.length === 0) {
        setError('No SKUs found in eBay listings')
        setLoading(false)
        return
      }
      
      // Find matching Shopify products for each SKU
      const matches: MatchedProduct[] = []
      
      for (const sku of skus) {
        console.log('[v0] SKU Matcher: Searching Shopify for SKU:', sku)
        const result = await findShopifyProductBySku(sku)
        console.log('[v0] SKU Matcher: Result for', sku, ':', result.success, result.product?.title)
        if (result.success && result.product) {
          matches.push({
            ebaySku: sku,
            shopifyProduct: result.product,
          })
        }
      }
      
      console.log('[v0] SKU Matcher: Found', matches.length, 'matches')
      
      // Sort by Shopify product creation date (most recent first)
      matches.sort((a, b) => 
        new Date(b.shopifyProduct.createdAt).getTime() - new Date(a.shopifyProduct.createdAt).getTime()
      )
      
      setMatchedProducts(matches)
      setLastUpdated(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchMatches()
    
    // Refresh every 5 minutes
    const interval = setInterval(fetchMatches, 5 * 60 * 1000)
    return () => clearInterval(interval)
  }, [])

  // Get the most recently created matched product
  const mostRecentMatch = matchedProducts[0]

  if (loading && !mostRecentMatch) {
    return (
      <Card className="mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Shopify SKU Match</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Scanning eBay SKUs for Shopify matches...
          </div>
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Shopify SKU Match</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive">{error}</p>
        </CardContent>
      </Card>
    )
  }

  if (!mostRecentMatch) {
    return (
      <Card className="mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Shopify SKU Match</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">No matching Shopify products found for eBay SKUs</p>
        </CardContent>
      </Card>
    )
  }

  const product = mostRecentMatch.shopifyProduct
  const matchingVariant = product.variants.find(v => v.sku === mostRecentMatch.ebaySku)

  return (
    <Card className="mb-6">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base font-semibold">Most Recent Shopify Match</CardTitle>
          <div className="flex items-center gap-2">
            {loading && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
            {lastUpdated && (
              <span className="text-xs text-muted-foreground">
                Updated {formatDistanceToNow(lastUpdated, { addSuffix: true })}
              </span>
            )}
            <Badge variant="secondary" className="text-xs">
              {matchedProducts.length} match{matchedProducts.length !== 1 ? 'es' : ''}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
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
            <div className="text-sm text-muted-foreground mb-1">
              <span className="font-medium">eBay SKU:</span> {mostRecentMatch.ebaySku}
              {matchingVariant && (
                <>
                  <span className="mx-2">|</span>
                  <span className="font-medium">Shopify SKU:</span> {matchingVariant.sku || 'N/A'}
                  <span className="mx-2">|</span>
                  <span className="font-medium">Price:</span> ${matchingVariant.price.toFixed(2)}
                  <span className="mx-2">|</span>
                  <span className="font-medium">Stock:</span> {matchingVariant.inventoryQuantity}
                </>
              )}
            </div>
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
      </CardContent>
    </Card>
  )
}
