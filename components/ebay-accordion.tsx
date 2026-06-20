'use client'

import { useState, useCallback } from 'react'
import { EbayInventory } from '@/components/ebay-inventory'

export function EbayAccordion() {
  const [, setInventoryCount] = useState<number | null>(null)

  const handleInventoryCountChange = useCallback((count: number) => {
    setInventoryCount(prev => prev === count ? prev : count)
  }, [])

  // Mount EbayInventory immediately — it renders its own skeleton while the
  // real inventory request is in flight, so no artificial delay is needed.
  return (
    <div className="space-y-4 px-4">
      <EbayInventory onCountChange={handleInventoryCountChange} />
    </div>
  )
}
