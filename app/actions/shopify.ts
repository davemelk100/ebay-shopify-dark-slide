'use server'

import { auth } from '@/lib/auth'
import { headers } from 'next/headers'

export interface ShopifyProduct {
  id: string
  title: string
  handle: string
  status: string
  vendor: string
  productType: string
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  imageUrl?: string | null
  imageAlt?: string | null
  images?: { src: string; alt: string | null }[]
  variants: {
    id: string
    title: string
    price: number
    compareAtPrice: number | null
    sku: string | null
    inventoryQuantity: number
    inventoryPolicy: string
    cost?: number | null
  }[]
  totalInventory: number
}

export interface ShopifyInventoryResponse {
  success: boolean
  products: ShopifyProduct[]
  pageInfo?: {
    hasNextPage: boolean
    hasPreviousPage: boolean
    startCursor?: string
    endCursor?: string
  }
  error?: string
}

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error('Unauthorized')
  return session.user.id
}

function getShopifyCredentials() {
  const shopDomain = process.env.SHOPIFY_SHOP_DOMAIN
  const clientId = process.env.SHOPIFY_API_KEY
  const clientSecret = process.env.SHOPIFY_API_SECRET_KEY
  
  if (!shopDomain || !clientId || !clientSecret) {
    return null
  }
  
  return { shopDomain, clientId, clientSecret }
}

// Cache for the access token
let cachedToken: { token: string; expiresAt: number } | null = null

async function getShopifyAccessToken(shopDomain: string, clientId: string, clientSecret: string): Promise<string | null> {
  // Check if we have a valid cached token (with 5 min buffer)
  if (cachedToken && cachedToken.expiresAt > Date.now() + 5 * 60 * 1000) {
    return cachedToken.token
  }
  
  try {
    const response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }),
    })
    
    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] Shopify OAuth error:', response.status, errorText)
      return null
    }
    
    const data = await response.json()
    
    if (data.access_token) {
      // Cache the token (expires_in is in seconds)
      const expiresIn = data.expires_in || 86399 // Default to ~24 hours
      cachedToken = {
        token: data.access_token,
        expiresAt: Date.now() + expiresIn * 1000,
      }
      return data.access_token
    }
    
    return null
  } catch (error) {
    console.log('[v0] Shopify OAuth request failed:', error)
    return null
  }
}

export async function getShopifyProducts(first: number = 25, after?: string): Promise<ShopifyInventoryResponse> {
  await getUserId() // Ensure user is authenticated
  
  const credentials = getShopifyCredentials()
  
  if (!credentials) {
    return { success: false, products: [], error: 'Shopify credentials not configured' }
  }
  
  const { shopDomain, clientId, clientSecret } = credentials
  
  // Get access token via OAuth
  const accessToken = await getShopifyAccessToken(shopDomain, clientId, clientSecret)
  
  if (!accessToken) {
    return { success: false, products: [], error: 'Failed to obtain Shopify access token' }
  }
  
  // Use Shopify Admin API with GraphQL
  const query = `
    query getProducts($first: Int!, $after: String) {
      products(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          hasPreviousPage
          startCursor
          endCursor
        }
        edges {
          node {
            id
            title
            handle
            status
            vendor
            productType
            createdAt
            updatedAt
            publishedAt
            totalInventory
            images(first: 1) {
              edges {
                node {
                  src
                  altText
                }
              }
            }
            variants(first: 100) {
              edges {
                node {
                  id
                  title
                  price
                  compareAtPrice
                  sku
                  inventoryQuantity
                  inventoryPolicy
                  inventoryItem {
                    unitCost {
                      amount
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  `

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 30000)

  try {
    const response = await fetch(`https://${shopDomain}/admin/api/2024-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
      body: JSON.stringify({
        query,
        variables: { first, after },
      }),
      signal: controller.signal,
    })

    clearTimeout(timeoutId)

    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] Shopify API error:', response.status, errorText)
      return { success: false, products: [], error: `Shopify API error: ${response.status}` }
    }

    const data = await response.json()

    if (data.errors) {
      console.log('[v0] Shopify GraphQL errors:', data.errors)
      return { success: false, products: [], error: data.errors[0]?.message || 'GraphQL error' }
    }

    const products: ShopifyProduct[] = data.data?.products?.edges?.map((edge: { node: { id: string; title: string; handle: string; status: string; vendor: string; productType: string; createdAt: string; updatedAt: string; publishedAt: string; totalInventory: number; images: { edges: Array<{ node: { src: string; altText: string | null } }> }; variants: { edges: Array<{ node: { id: string; title: string; price: string; compareAtPrice: string | null; sku: string | null; inventoryQuantity: number; inventoryPolicy: string } }> } } }) => {
      const node = edge.node
      return {
        id: node.id,
        title: node.title,
        handle: node.handle,
        status: node.status,
        vendor: node.vendor,
        productType: node.productType,
        createdAt: node.createdAt,
        updatedAt: node.updatedAt,
        publishedAt: node.publishedAt,
        totalInventory: node.totalInventory,
        imageUrl: node.images.edges[0]?.node.src || null,
        imageAlt: node.images.edges[0]?.node.altText || null,
        variants: node.variants.edges.map((varEdge: { node: { id: string; title: string; price: string; compareAtPrice: string | null; sku: string | null; inventoryQuantity: number; inventoryPolicy: string; inventoryItem?: { unitCost?: { amount: string } } } }) => ({
          id: varEdge.node.id,
          title: varEdge.node.title,
          price: parseFloat(varEdge.node.price),
          compareAtPrice: varEdge.node.compareAtPrice ? parseFloat(varEdge.node.compareAtPrice) : null,
          sku: varEdge.node.sku,
          inventoryQuantity: varEdge.node.inventoryQuantity,
          inventoryPolicy: varEdge.node.inventoryPolicy,
          cost: varEdge.node.inventoryItem?.unitCost?.amount ? parseFloat(varEdge.node.inventoryItem.unitCost.amount) : null,
        })),
      }
    }) || []

    const pageInfo = data.data?.products?.pageInfo

    return {
      success: true,
      products,
      pageInfo: pageInfo ? {
        hasNextPage: pageInfo.hasNextPage,
        hasPreviousPage: pageInfo.hasPreviousPage,
        startCursor: pageInfo.startCursor,
        endCursor: pageInfo.endCursor,
      } : undefined,
    }
  } catch (error) {
    clearTimeout(timeoutId)
    if (error instanceof Error && error.name === 'AbortError') {
      return { success: false, products: [], error: 'Request timed out' }
    }
    console.log('[v0] Shopify fetch error:', error)
    return { success: false, products: [], error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Find the most recently created active Shopify product with a matching SKU
export async function findShopifyProductBySku(sku: string): Promise<{ success: boolean; product?: ShopifyProduct; error?: string }> {
  if (!sku) {
    return { success: false, error: 'SKU is required' }
  }
  
  const credentials = getShopifyCredentials()
  
  if (!credentials) {
    return { success: false, error: 'Shopify credentials not configured' }
  }
  
  const { shopDomain, clientId, clientSecret } = credentials
  
  // Get access token via OAuth
  const accessToken = await getShopifyAccessToken(shopDomain, clientId, clientSecret)
  
  if (!accessToken) {
    return { success: false, error: 'Failed to obtain Shopify access token' }
  }
  
  // Look up the SKU via the productVariants index. Shopify's product-level
  // `products(query:"sku:...")` search index is eventually-consistent and often
  // returns NOTHING for a SKU that clearly exists, which was hiding valid bids.
  // Querying productVariants hits the variant index directly and is the
  // documented way to find a product by SKU.
  const graphqlQuery = String.raw`
    query findVariantBySku($searchQuery: String!) {
      productVariants(first: 50, query: $searchQuery) {
        edges {
          node {
            id
            title
            price
            compareAtPrice
            sku
            inventoryQuantity
            inventoryPolicy
            inventoryItem {
              unitCost {
                amount
              }
            }
            product {
              id
              title
              handle
              status
              vendor
              productType
              createdAt
              updatedAt
              publishedAt
              totalInventory
              images(first: 1) {
                edges {
                  node {
                    src
                    altText
                  }
                }
              }
            }
          }
        }
      }
    }
  `
  
  try {
    const response = await fetch(`https://${shopDomain}/admin/api/2024-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
      body: JSON.stringify({
        query: graphqlQuery,
        variables: { searchQuery: `sku:${sku}` },
      }),
    })
    
    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] Shopify SKU search error:', response.status, errorText)
      return { success: false, error: `Shopify API error: ${response.status}` }
    }
    
    const data = await response.json()
    
    if (data.errors) {
      return { success: false, error: data.errors[0]?.message || 'GraphQL error' }
    }

    type VariantNode = {
      id: string
      title: string
      price: string
      compareAtPrice: string | null
      sku: string | null
      inventoryQuantity: number
      inventoryPolicy: string
      inventoryItem?: { unitCost?: { amount?: string } }
      product: {
        id: string
        title: string
        handle: string
        status: string
        vendor: string
        productType: string
        createdAt: string
        updatedAt: string
        publishedAt: string | null
        totalInventory: number
        images: { edges: { node: { src: string | null; altText: string | null } }[] }
      }
    }

    const variantEdges: { node: VariantNode }[] = data.data?.productVariants?.edges || []

    // The `sku:` search can fuzzy/partial match, so enforce an EXACT SKU equality
    // (normalized: trim + case-insensitive) per the matching rule.
    const normalizedQuery = sku.trim().toLowerCase()
    const exactMatches = variantEdges.filter(
      (e) => (e.node.sku ?? '').trim().toLowerCase() === normalizedQuery
    )

    console.log(`[v0] SKU search "${sku}": productVariants returned ${variantEdges.length} variant(s), ${exactMatches.length} exact match(es).`)

    if (exactMatches.length === 0) {
      return { success: true, product: undefined } // No matching product found
    }

    // Prefer the most recently created parent product when several variants match.
    exactMatches.sort(
      (a, b) =>
        new Date(b.node.product.createdAt).getTime() - new Date(a.node.product.createdAt).getTime()
    )

    const matched = exactMatches[0].node
    const node = matched.product
    const product: ShopifyProduct = {
      id: node.id,
      title: node.title,
      handle: node.handle,
      status: node.status,
      vendor: node.vendor,
      productType: node.productType,
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
      publishedAt: node.publishedAt,
      totalInventory: node.totalInventory,
      imageUrl: node.images.edges[0]?.node.src || null,
      imageAlt: node.images.edges[0]?.node.altText || null,
      variants: [
        {
          id: matched.id,
          title: matched.title,
          price: parseFloat(matched.price),
          compareAtPrice: matched.compareAtPrice ? parseFloat(matched.compareAtPrice) : null,
          sku: matched.sku,
          inventoryQuantity: matched.inventoryQuantity,
          inventoryPolicy: matched.inventoryPolicy,
          cost: matched.inventoryItem?.unitCost?.amount
            ? parseFloat(matched.inventoryItem.unitCost.amount)
            : null,
        },
      ],
    }

    return { success: true, product }
  } catch (error) {
    console.log('[v0] Shopify SKU search failed:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}
              }
            }
            variants(first: 100) {
              edges {
                node {
                  id
                  title
                  price
                  compareAtPrice
                  sku
                  inventoryQuantity
                  inventoryPolicy
                  inventoryItem {
                    unitCost {
                      amount
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  `
  
  try {
    const response = await fetch(`https://${shopDomain}/admin/api/2024-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
      body: JSON.stringify({
        query: graphqlQuery,
        variables: { searchQuery: `sku:${sku}` },
      }),
    })
    
    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] Shopify SKU search error:', response.status, errorText)
      return { success: false, error: `Shopify API error: ${response.status}` }
    }
    
    const data = await response.json()
    
    if (data.errors) {
      return { success: false, error: data.errors[0]?.message || 'GraphQL error' }
    }
    
    const products = data.data?.products?.edges || []

    console.log(`[v0] SKU search "${sku}": Shopify returned ${products.length} product(s). Variant SKUs:`,
      products.flatMap((e: { node: { variants: { edges: { node: { sku: string | null } }[] } } }) =>
        e.node.variants.edges.map(v => v.node.sku)))

    // Find the first product that actually has a variant matching the SKU.
    // Compare normalized (trimmed + case-insensitive) so trivial formatting
    // differences between eBay and Shopify SKUs don't break the join.
    const normalizedQuery = sku.trim().toLowerCase()
    for (const edge of products) {
      const node = edge.node
      const matchingVariant = node.variants.edges.find(
        (v: { node: { sku: string | null } }) =>
          (v.node.sku ?? '').trim().toLowerCase() === normalizedQuery
      )
      
      if (matchingVariant) {
        const product: ShopifyProduct = {
          id: node.id,
          title: node.title,
          handle: node.handle,
          status: node.status,
          vendor: node.vendor,
          productType: node.productType,
          createdAt: node.createdAt,
          updatedAt: node.updatedAt,
          publishedAt: node.publishedAt,
          totalInventory: node.totalInventory,
          imageUrl: node.images.edges[0]?.node.src || null,
          imageAlt: node.images.edges[0]?.node.altText || null,
          variants: node.variants.edges.map((varEdge: { node: { id: string; title: string; price: string; compareAtPrice: string | null; sku: string | null; inventoryQuantity: number; inventoryPolicy: string; inventoryItem?: { unitCost?: { amount?: string } } } }) => ({
            id: varEdge.node.id,
            title: varEdge.node.title,
            price: parseFloat(varEdge.node.price),
            compareAtPrice: varEdge.node.compareAtPrice ? parseFloat(varEdge.node.compareAtPrice) : null,
            sku: varEdge.node.sku,
            inventoryQuantity: varEdge.node.inventoryQuantity,
            inventoryPolicy: varEdge.node.inventoryPolicy,
            cost: varEdge.node.inventoryItem?.unitCost?.amount ? parseFloat(varEdge.node.inventoryItem.unitCost.amount) : null,
          })),
        }
        
        return { success: true, product }
      }
    }
    return { success: true, product: undefined } // No matching product found
  } catch (error) {
    console.log('[v0] Shopify SKU search failed:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export async function getShopifyProduct(productId: string): Promise<{ success: boolean; product?: ShopifyProduct; error?: string }> {
  await getUserId()
  
  const credentials = getShopifyCredentials()
  
  if (!credentials) {
    return { success: false, error: 'Shopify credentials not configured' }
  }
  
  const { shopDomain, clientId, clientSecret } = credentials
  
  // Get access token via OAuth
  const accessToken = await getShopifyAccessToken(shopDomain, clientId, clientSecret)
  
  if (!accessToken) {
    return { success: false, error: 'Failed to obtain Shopify access token' }
  }
  
  const query = `
    query getProduct($id: ID!) {
      product(id: $id) {
        id
        title
        handle
        status
        vendor
        productType
        createdAt
        updatedAt
        publishedAt
        totalInventory
        images(first: 5) {
          edges {
            node {
              src
              altText
            }
          }
        }
            variants(first: 100) {
              edges {
                node {
                  id
                  title
                  price
                  compareAtPrice
                  sku
                  inventoryQuantity
                  inventoryPolicy
                  inventoryItem {
                    unitCost {
                      amount
                    }
                  }
                }
              }
            }
      }
    }
  `
  
  try {
    const response = await fetch(`https://${shopDomain}/admin/api/2024-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
      body: JSON.stringify({
        query,
        variables: { id: productId },
      }),
    })
    
    if (!response.ok) {
      return { success: false, error: `Shopify API error: ${response.status}` }
    }
    
    const data = await response.json()
    
    if (data.errors) {
      return { success: false, error: data.errors[0]?.message || 'GraphQL error' }
    }
    
    const node = data.data?.product
    
    if (!node) {
      return { success: false, error: 'Product not found' }
    }
    
    const product: ShopifyProduct = {
      id: node.id,
      title: node.title,
      handle: node.handle,
      status: node.status,
      vendor: node.vendor,
      productType: node.productType,
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
      publishedAt: node.publishedAt,
      totalInventory: node.totalInventory,
      images: node.images.edges.map((imgEdge: any) => ({
        src: imgEdge.node.src,
        alt: imgEdge.node.altText,
      })),
      variants: node.variants.edges.map((varEdge: any) => ({
        id: varEdge.node.id,
        title: varEdge.node.title,
        price: varEdge.node.price,
        compareAtPrice: varEdge.node.compareAtPrice,
        sku: varEdge.node.sku,
        inventoryQuantity: varEdge.node.inventoryQuantity,
        inventoryPolicy: varEdge.node.inventoryPolicy,
      })),
    }
    
    return { success: true, product }
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to fetch product' 
    }
  }
}

// Full SKU scan - fetches all products from both eBay and Shopify and finds matches
export interface SkuScanResult {
  ebaySku: string
  ebayTitle: string
  ebayItemId: string
  ebayPrice: number
  ebayQuantity: number
  shopifyProduct?: {
    id: string
    title: string
    handle: string
    status: string
    sku: string
    price: number
    cost: number | null
    inventoryQuantity: number
    createdAt: string
    imageUrl: string | null
  }
}

export interface SkuScanResponse {
  success: boolean
  matches: SkuScanResult[]
  ebayOnlyCount: number
  matchedCount: number
  totalEbaySkus: number
  totalShopifySkus: number
  error?: string
}

export async function scanAllSkus(): Promise<SkuScanResponse> {
  await getUserId()
  
  const credentials = getShopifyCredentials()
  
  if (!credentials) {
    return { 
      success: false, 
      matches: [], 
      ebayOnlyCount: 0, 
      matchedCount: 0, 
      totalEbaySkus: 0, 
      totalShopifySkus: 0,
      error: 'Shopify credentials not configured' 
    }
  }
  
  const { shopDomain, clientId, clientSecret } = credentials
  
  // Get access token via OAuth
  const accessToken = await getShopifyAccessToken(shopDomain, clientId, clientSecret)
  
  if (!accessToken) {
    return { 
      success: false, 
      matches: [], 
      ebayOnlyCount: 0, 
      matchedCount: 0, 
      totalEbaySkus: 0, 
      totalShopifySkus: 0,
      error: 'Failed to obtain Shopify access token' 
    }
  }
  
  try {
    // Import eBay function
    const { getEbayInventory } = await import('./ebay')
    
    // Start eBay fetch immediately in parallel - fetch more pages to find matches
    const ebayPromise = Promise.all([
      getEbayInventory(1, 100),
      getEbayInventory(2, 100),
      getEbayInventory(3, 100),
      getEbayInventory(4, 100),
      getEbayInventory(5, 100),
    ])
    
    // Fetch Shopify products (limit to 300 for performance)
    const allShopifyProducts: Array<{
      id: string
      title: string
      handle: string
      status: string
      createdAt: string
      imageUrl: string | null
      variants: Array<{ sku: string | null; price: string; inventoryQuantity: number; cost: number | null }>
    }> = []
    
    let hasNextPage = true
    let cursor: string | undefined
    
    while (hasNextPage) {
      const query = `
        query getProducts($first: Int!, $after: String) {
          products(first: $first, after: $after) {
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              node {
                id
                title
                handle
                status
                createdAt
                images(first: 1) {
                  edges {
                    node {
                      src
                    }
                  }
                }
                variants(first: 100) {
                  edges {
                    node {
                      sku
                      price
                      inventoryQuantity
                      inventoryItem {
                        unitCost {
                          amount
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      `
      
      const response = await fetch(`https://${shopDomain}/admin/api/2024-01/graphql.json`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': accessToken,
        },
        body: JSON.stringify({
          query,
          variables: { first: 100, after: cursor },
        }),
      })
      
      if (!response.ok) {
        break
      }
      
      const data = await response.json()
      const products = data.data?.products
      
      if (!products) break
      
      for (const edge of products.edges) {
        const node = edge.node
        allShopifyProducts.push({
          id: node.id,
          title: node.title,
          handle: node.handle,
          status: node.status,
          createdAt: node.createdAt,
          imageUrl: node.images.edges[0]?.node.src || null,
          variants: node.variants.edges.map((v: any) => ({
            sku: v.node.sku,
            price: v.node.price,
            inventoryQuantity: v.node.inventoryQuantity,
            cost: v.node.inventoryItem?.unitCost?.amount ? parseFloat(v.node.inventoryItem.unitCost.amount) : null,
          })),
        })
      }
      
      hasNextPage = products.pageInfo.hasNextPage
      cursor = products.pageInfo.endCursor
      
      // Limit to 500 products (5 pages) for performance
      if (allShopifyProducts.length >= 500) break
    }
    
    // Build a map of Shopify SKUs to products (most recent first)
    const shopifySkuMap = new Map<string, {
      id: string
      title: string
      handle: string
      status: string
      sku: string
      price: number
      cost: number | null
      inventoryQuantity: number
      createdAt: string
      imageUrl: string | null
    }>()
    
    // Sort by createdAt descending so most recent wins
    allShopifyProducts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    
    for (const product of allShopifyProducts) {
      for (const variant of product.variants) {
        if (variant.sku && !shopifySkuMap.has(variant.sku)) {
          shopifySkuMap.set(variant.sku, {
            id: product.id,
            title: product.title,
            handle: product.handle,
            status: product.status,
            sku: variant.sku,
            price: parseFloat(variant.price),
            cost: variant.cost,
            inventoryQuantity: variant.inventoryQuantity,
            createdAt: product.createdAt,
            imageUrl: product.imageUrl,
          })
        }
      }
    }
    
    // Await the eBay fetch that started in parallel
    const allEbayItems: Array<{
      sku: string
      title: string
      itemId: string
      price: number
      quantity: number
    }> = []
    
    const ebayPages = await ebayPromise
    
    for (const ebayResult of ebayPages) {
      if (ebayResult.success && ebayResult.items) {
        for (const item of ebayResult.items) {
          if (item.sku) {
            allEbayItems.push({
              sku: item.sku,
              title: item.title,
              itemId: item.itemId,
              price: item.currentPrice,
              quantity: item.quantity,
            })
          }
        }
      }
    }
    
    // Build results - match eBay SKUs to Shopify
    const matches: SkuScanResult[] = []
    let matchedCount = 0
    
    for (const ebayItem of allEbayItems) {
      const shopifyMatch = shopifySkuMap.get(ebayItem.sku)
      
      matches.push({
        ebaySku: ebayItem.sku,
        ebayTitle: ebayItem.title,
        ebayItemId: ebayItem.itemId,
        ebayPrice: ebayItem.price,
        ebayQuantity: ebayItem.quantity,
        shopifyProduct: shopifyMatch,
      })
      
      if (shopifyMatch) {
        matchedCount++
      }
    }
    
    // Sort: matched first, then by SKU
    matches.sort((a, b) => {
      if (a.shopifyProduct && !b.shopifyProduct) return -1
      if (!a.shopifyProduct && b.shopifyProduct) return 1
      return a.ebaySku.localeCompare(b.ebaySku)
    })
    
    return {
      success: true,
      matches,
      ebayOnlyCount: matches.length - matchedCount,
      matchedCount,
      totalEbaySkus: allEbayItems.length,
      totalShopifySkus: shopifySkuMap.size,
    }
  } catch (error) {
    return {
      success: false,
      matches: [],
      ebayOnlyCount: 0,
      matchedCount: 0,
      totalEbaySkus: 0,
      totalShopifySkus: 0,
      error: error instanceof Error ? error.message : 'Failed to scan SKUs',
    }
  }
}
