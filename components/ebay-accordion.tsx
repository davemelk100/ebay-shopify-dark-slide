'use client'

import { useState, useCallback, useEffect } from 'react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Loader2 } from 'lucide-react'
import { EbayOffers } from '@/components/ebay-offers'
import { EbaySales } from '@/components/ebay-sales'
import { EbayInventory } from '@/components/ebay-inventory'
import { SkuMatches } from '@/components/sku-matches'

export function EbayAccordion() {
  const [salesStats, setSalesStats] = useState<{ count: number; total: number } | null>(null)
  const [inventoryCount, setInventoryCount] = useState<number | null>(null)
  const [matchCount, setMatchCount] = useState<number | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    // Show loading state briefly on initial mount
    const timer = setTimeout(() => setIsLoading(false), 500)
    return () => clearTimeout(timer)
  }, [])

  const handleSalesStatsChange = useCallback((count: number, total: number) => {
    setSalesStats(prev => {
      if (prev?.count === count && prev?.total === total) return prev
      return { count, total }
    })
  }, [])

  const handleInventoryCountChange = useCallback((count: number) => {
    setInventoryCount(prev => prev === count ? prev : count)
  }, [])

  const handleMatchCountChange = useCallback((count: number) => {
    setMatchCount(prev => prev === count ? prev : count)
  }, [])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        <span className="ml-3 text-muted-foreground">Loading eBay data...</span>
      </div>
    )
  }

  return (
    <Accordion type="multiple" defaultValue={["offers", "sales", "inventory", "matches"]} className="space-y-4">
      <AccordionItem value="offers" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">Offers & Bids</AccordionTrigger>
        <AccordionContent>
          <EbayOffers />
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="sales" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">
          <div className="flex items-center gap-2">
            Recent Sales
            {salesStats && salesStats.count > 0 && (
              <Badge className="bg-green-500 font-normal">
                {salesStats.count} Sales (${salesStats.total.toFixed(2)})
              </Badge>
            )}
          </div>
        </AccordionTrigger>
        <AccordionContent>
          <EbaySales onStatsChange={handleSalesStatsChange} />
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="inventory" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">
          <div className="flex items-center gap-2">
            Inventory
            {inventoryCount !== null && inventoryCount > 0 && (
              <span className="text-sm font-normal text-muted-foreground">
                {inventoryCount.toLocaleString()} active listings
              </span>
            )}
          </div>
        </AccordionTrigger>
        <AccordionContent>
          <EbayInventory onCountChange={handleInventoryCountChange} />
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="matches" className="border rounded-lg px-4">
        <AccordionTrigger className="text-base font-semibold">
          <div className="flex items-center gap-2">
            Matches
            {matchCount !== null && matchCount > 0 && (
              <Badge className="bg-blue-500 font-normal">
                {matchCount} SKU matches
              </Badge>
            )}
          </div>
        </AccordionTrigger>
        <AccordionContent>
          <SkuMatches onMatchCountChange={handleMatchCountChange} />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
