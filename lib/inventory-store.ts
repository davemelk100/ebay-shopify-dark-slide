'use client'

import { getShopifyProducts, type ShopifyProduct } from '@/app/actions/shopify'
import { getEbayInventory } from '@/app/actions/ebay'

const SHOPIFY_CACHE_KEY = 'inventory-shopify-cache'
const EBAY_CACHE_KEY = 'inventory-ebay-cache'
const CACHE_DURATION = 15 * 60 * 1000 // 15 minutes

interface ShopifyCache {
  skuMap: Record<string, ShopifyProduct>
  lastUpdated: string
}

interface EbayItem {
  sku: string
  title: string
  price: number
  itemId: string
  quantity: number
}

interface EbayCache {
  items: EbayItem[]
  skuMap: Record<string, EbayItem>
  lastUpdated: string
}

// In-memory store for faster access
let shopifySkuMap: Map<string, ShopifyProduct> | null = null
let ebaySkuMap: Map<string, EbayItem> | null = null
let ebayItems: EbayItem[] = []
let isLoadingShopify = false
let isLoadingEbay = false
let shopifyLoadPromise: Promise<void> | null = null
let ebayLoadPromise: Promise<void> | null = null

function getShopifyFromStorage(): ShopifyCache | null {
  if (typeof window === 'undefined') return null
  try {
    const data = localStorage.getItem(SHOPIFY_CACHE_KEY)
    if (!data) return null
    const parsed = JSON.parse(data) as ShopifyCache
    const age = Date.now() - new Date(parsed.lastUpdated).getTime()
    if (age > CACHE_DURATION) return null
    return parsed
  } catch {
    return null
  }
}

function getEbayFromStorage(): EbayCache | null {
  if (typeof window === 'undefined') return null
  try {
    const data = localStorage.getItem(EBAY_CACHE_KEY)
    if (!data) return null
    const parsed = JSON.parse(data) as EbayCache
    const age = Date.now() - new Date(parsed.lastUpdated).getTime()
    if (age > CACHE_DURATION) return null
    return parsed
  } catch {
    return null
  }
}

function saveShopifyToStorage(map: Map<string, ShopifyProduct>) {
  if (typeof window === 'undefined') return
  try {
    const cache: ShopifyCache = {
      skuMap: Object.fromEntries(map),
      lastUpdated: new Date().toISOString(),
    }
    localStorage.setItem(SHOPIFY_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Ignore storage errors
  }
}

function saveEbayToStorage(items: EbayItem[], map: Map<string, EbayItem>) {
  if (typeof window === 'undefined') return
  try {
    const cache: EbayCache = {
      items,
      skuMap: Object.fromEntries(map),
      lastUpdated: new Date().toISOString(),
    }
    localStorage.setItem(EBAY_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Ignore storage errors
  }
}

export async function loadShopifyInventory(force = false): Promise<Map<string, ShopifyProduct>> {
  // Return cached if available
  if (shopifySkuMap && !force) {
    return shopifySkuMap
  }
  
  // Check localStorage
  if (!force) {
    const cached = getShopifyFromStorage()
    if (cached) {
      shopifySkuMap = new Map(Object.entries(cached.skuMap))
      return shopifySkuMap
    }
  }
  
  // If already loading, wait for it
  if (isLoadingShopify && shopifyLoadPromise) {
    await shopifyLoadPromise
    return shopifySkuMap || new Map()
  }
  
  // Start loading
  isLoadingShopify = true
  shopifyLoadPromise = (async () => {
    try {
      const map = new Map<string, ShopifyProduct>()
      let cursor: string | undefined
      let hasMore = true
      let pageCount = 0
      const maxPages = 5 // Limit to 500 products for fast initial load
      
      while (hasMore && pageCount < maxPages) {
        pageCount++
        const result = await getShopifyProducts(100, cursor)
        if (!result.success || !result.products || result.products.length === 0) {
          hasMore = false
          break
        }
        
        for (const product of result.products) {
          for (const variant of product.variants) {
            if (variant.sku && !map.has(variant.sku)) {
              map.set(variant.sku, product)
            }
          }
        }
        
        hasMore = result.pageInfo?.hasNextPage ?? false
        cursor = result.pageInfo?.endCursor
      }
      
      shopifySkuMap = map
      saveShopifyToStorage(map)
    } finally {
      isLoadingShopify = false
      shopifyLoadPromise = null
    }
  })()
  
  await shopifyLoadPromise
  return shopifySkuMap || new Map()
}

export async function loadEbayInventory(force = false): Promise<{ items: EbayItem[]; skuMap: Map<string, EbayItem> }> {
  // Return cached if available
  if (ebaySkuMap && ebayItems.length > 0 && !force) {
    return { items: ebayItems, skuMap: ebaySkuMap }
  }
  
  // Check localStorage
  if (!force) {
    const cached = getEbayFromStorage()
    if (cached) {
      ebayItems = cached.items
      ebaySkuMap = new Map(Object.entries(cached.skuMap))
      return { items: ebayItems, skuMap: ebaySkuMap }
    }
  }
  
  // If already loading, wait for it
  if (isLoadingEbay && ebayLoadPromise) {
    await ebayLoadPromise
    return { items: ebayItems, skuMap: ebaySkuMap || new Map() }
  }
  
  // Start loading
  isLoadingEbay = true
  ebayLoadPromise = (async () => {
    try {
      const items: EbayItem[] = []
      const map = new Map<string, EbayItem>()
      
      // Fetch first page to get total
      const firstPage = await getEbayInventory(1, 100)
      if (!firstPage.success || !firstPage.items) {
        return
      }
      
      // Process first page
      for (const item of firstPage.items) {
        if (item.sku) {
          const ebayItem: EbayItem = {
            sku: item.sku,
            title: item.title,
            price: item.currentPrice,
            itemId: item.itemId,
            quantity: item.quantity,
          }
          items.push(ebayItem)
          if (!map.has(item.sku)) {
            map.set(item.sku, ebayItem)
          }
        }
      }
      
      // Calculate total pages
      const totalItems = firstPage.totalItems || firstPage.items.length
      const totalPages = Math.ceil(totalItems / 100)
      
      // Fetch remaining pages in parallel batches
      if (totalPages > 1) {
        const batchSize = 10
        for (let startPage = 2; startPage <= totalPages; startPage += batchSize) {
          const endPage = Math.min(startPage + batchSize - 1, totalPages)
          const promises = []
          for (let p = startPage; p <= endPage; p++) {
            promises.push(getEbayInventory(p, 100))
          }
          
          const results = await Promise.all(promises)
          for (const result of results) {
            if (result.success && result.items) {
              for (const item of result.items) {
                if (item.sku) {
                  const ebayItem: EbayItem = {
                    sku: item.sku,
                    title: item.title,
                    price: item.currentPrice,
                    itemId: item.itemId,
                    quantity: item.quantity,
                  }
                  items.push(ebayItem)
                  if (!map.has(item.sku)) {
                    map.set(item.sku, ebayItem)
                  }
                }
              }
            }
          }
        }
      }
      
      ebayItems = items
      ebaySkuMap = map
      saveEbayToStorage(items, map)
    } finally {
      isLoadingEbay = false
      ebayLoadPromise = null
    }
  })()
  
  await ebayLoadPromise
  return { items: ebayItems, skuMap: ebaySkuMap || new Map() }
}

// Preload both inventories in parallel
export function preloadInventories() {
  // Fire and forget - load in background
  loadShopifyInventory()
  loadEbayInventory()
}

// Get current loading status
export function getLoadingStatus() {
  return {
    shopifyLoading: isLoadingShopify,
    ebayLoading: isLoadingEbay,
    shopifyLoaded: shopifySkuMap !== null,
    ebayLoaded: ebaySkuMap !== null,
    shopifyCount: shopifySkuMap?.size ?? 0,
    ebayCount: ebaySkuMap?.size ?? 0,
  }
}

// Get matches instantly from preloaded data
export function getMatches(): Array<{
  sku: string
  ebayItem: EbayItem
  shopifyProduct: ShopifyProduct
}> {
  if (!shopifySkuMap || !ebaySkuMap) return []
  
  const matches: Array<{
    sku: string
    ebayItem: EbayItem
    shopifyProduct: ShopifyProduct
  }> = []
  
  for (const [sku, ebayItem] of ebaySkuMap) {
    const shopifyProduct = shopifySkuMap.get(sku)
    if (shopifyProduct) {
      matches.push({ sku, ebayItem, shopifyProduct })
    }
  }
  
  return matches
}
