'use client'

import { useState, useCallback, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { EbayInventory } from '@/components/ebay-inventory'

export function EbayAccordion() {
  const [inventoryCount, setInventoryCount] = useState<number | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    // Show loading state briefly on initial mount
    const timer = setTimeout(() => setIsLoading(false), 500)
    return () => clearTimeout(timer)
  }, [])

  const handleInventoryCountChange = useCallback((count: number) => {
    setInventoryCount(prev => prev === count ? prev : count)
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
    <div className="space-y-4 px-4">
      {inventoryCount !== null && inventoryCount > 0 && (
        <div className="text-sm font-normal text-muted-foreground">
          {inventoryCount.toLocaleString()} active listings
        </div>
      )}
      <EbayInventory onCountChange={handleInventoryCountChange} />
    </div>
  )
}
