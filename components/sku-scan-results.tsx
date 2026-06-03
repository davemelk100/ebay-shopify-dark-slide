'use client'

import { useState } from 'react'
import { scanAllSkus, type SkuScanResult } from '@/app/actions/shopify'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, RefreshCw, CheckCircle2, XCircle, ExternalLink, Search } from 'lucide-react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDistanceToNow } from 'date-fns'

export function SkuScanResults() {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [matches, setMatches] = useState<SkuScanResult[]>([])
  const [stats, setStats] = useState<{
    matchedCount: number
    ebayOnlyCount: number
    totalEbaySkus: number
    totalShopifySkus: number
  } | null>(null)
  const [hasScanned, setHasScanned] = useState(false)

  async function runScan() {
    setLoading(true)
    setError(null)
    
    try {
      const result = await scanAllSkus()
      
      if (!result.success) {
        setError(result.error || 'Failed to scan SKUs')
        return
      }
      
      setMatches(result.matches)
      setStats({
        matchedCount: result.matchedCount,
        ebayOnlyCount: result.ebayOnlyCount,
        totalEbaySkus: result.totalEbaySkus,
        totalShopifySkus: result.totalShopifySkus,
      })
      setHasScanned(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Search className="h-5 w-5" />
              SKU Cross-Reference Scan
            </CardTitle>
            <CardDescription>
              Scan all eBay and Shopify inventory to find matching SKUs
            </CardDescription>
          </div>
          <Button onClick={runScan} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Scanning...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                {hasScanned ? 'Rescan' : 'Start Scan'}
              </>
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="text-red-500 text-sm mb-4 p-3 bg-red-50 rounded-md">
            {error}
          </div>
        )}
        
        {loading && (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="h-8 w-8 animate-spin mb-4" />
            <p>Scanning all inventory...</p>
            <p className="text-xs mt-1">This may take a minute for large inventories</p>
          </div>
        )}
        
        {!loading && !hasScanned && !error && (
          <div className="text-center py-12 text-muted-foreground">
            <Search className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>Click &quot;Start Scan&quot; to compare eBay and Shopify inventory</p>
          </div>
        )}
        
        {!loading && hasScanned && stats && (
          <>
            {/* Stats Summary */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <div className="bg-muted/50 rounded-lg p-4 text-center">
                <div className="text-2xl font-bold text-green-600">{stats.matchedCount}</div>
                <div className="text-xs text-muted-foreground">Matched SKUs</div>
              </div>
              <div className="bg-muted/50 rounded-lg p-4 text-center">
                <div className="text-2xl font-bold text-orange-600">{stats.ebayOnlyCount}</div>
                <div className="text-xs text-muted-foreground">eBay Only</div>
              </div>
              <div className="bg-muted/50 rounded-lg p-4 text-center">
                <div className="text-2xl font-bold">{stats.totalEbaySkus}</div>
                <div className="text-xs text-muted-foreground">Total eBay SKUs</div>
              </div>
              <div className="bg-muted/50 rounded-lg p-4 text-center">
                <div className="text-2xl font-bold">{stats.totalShopifySkus}</div>
                <div className="text-xs text-muted-foreground">Total Shopify SKUs</div>
              </div>
            </div>
            
            {/* Results Table */}
            {matches.length > 0 ? (
              <div className="rounded-md border max-h-[500px] overflow-auto">
                <Table>
                  <TableHeader className="sticky top-0 bg-background">
                    <TableRow>
                      <TableHead className="w-[60px]">Match</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead>eBay Title</TableHead>
                      <TableHead className="text-right">eBay Price</TableHead>
                      <TableHead>Shopify Title</TableHead>
                      <TableHead className="text-right">Shopify Price</TableHead>
                      <TableHead className="text-right">Stock</TableHead>
                      <TableHead>Created</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {matches.map((match, idx) => (
                      <TableRow key={idx} className={!match.shopifyProduct ? 'bg-orange-50/50' : ''}>
                        <TableCell>
                          {match.shopifyProduct ? (
                            <CheckCircle2 className="h-5 w-5 text-green-600" />
                          ) : (
                            <XCircle className="h-5 w-5 text-orange-500" />
                          )}
                        </TableCell>
                        <TableCell>
                          <code className="text-xs bg-muted px-1 py-0.5 rounded">
                            {match.ebaySku}
                          </code>
                        </TableCell>
                        <TableCell>
                          <div className="max-w-[200px] truncate text-sm" title={match.ebayTitle}>
                            {match.ebayTitle}
                          </div>
                          <a
                            href={`https://www.ebay.com/itm/${match.ebayItemId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-600 hover:underline flex items-center gap-1"
                          >
                            View <ExternalLink className="h-3 w-3" />
                          </a>
                        </TableCell>
                        <TableCell className="text-right font-mono text-sm">
                          ${match.ebayPrice.toFixed(2)}
                        </TableCell>
                        <TableCell>
                          {match.shopifyProduct ? (
                            <div className="max-w-[200px] truncate text-sm" title={match.shopifyProduct.title}>
                              {match.shopifyProduct.title}
                            </div>
                          ) : (
                            <span className="text-muted-foreground text-sm">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono text-sm">
                          {match.shopifyProduct ? `$${match.shopifyProduct.price.toFixed(2)}` : '-'}
                        </TableCell>
                        <TableCell className="text-right">
                          {match.shopifyProduct ? (
                            <Badge variant={match.shopifyProduct.inventoryQuantity > 0 ? 'default' : 'destructive'}>
                              {match.shopifyProduct.inventoryQuantity}
                            </Badge>
                          ) : '-'}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {match.shopifyProduct
                            ? formatDistanceToNow(new Date(match.shopifyProduct.createdAt), { addSuffix: true })
                            : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                No eBay items with SKUs found
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
