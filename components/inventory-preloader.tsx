'use client'

import { useEffect } from 'react'
import { preloadInventories } from '@/lib/inventory-store'

export function InventoryPreloader() {
  useEffect(() => {
    // Start preloading inventories as soon as any page mounts
    preloadInventories()
  }, [])
  
  return null
}
