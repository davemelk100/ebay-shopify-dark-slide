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
  images: { src: string; alt: string | null }[]
  variants: {
    id: string
    title: string
    price: string
    compareAtPrice: string | null
    sku: string | null
    inventoryQuantity: number
    inventoryPolicy: string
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
      console.log('[v0] Shopify access token obtained, expires in', expiresIn, 'seconds')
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
        variants: node.variants.edges.map((varEdge: { node: { id: string; title: string; price: string; compareAtPrice: string | null; sku: string | null; inventoryQuantity: number; inventoryPolicy: string } }) => ({
          id: varEdge.node.id,
          title: varEdge.node.title,
          price: parseFloat(varEdge.node.price),
          compareAtPrice: varEdge.node.compareAtPrice ? parseFloat(varEdge.node.compareAtPrice) : null,
          sku: varEdge.node.sku,
          inventoryQuantity: varEdge.node.inventoryQuantity,
          inventoryPolicy: varEdge.node.inventoryPolicy,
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
  
  // Query for active products with matching SKU, sorted by created date descending
  const graphqlQuery = String.raw`
    query findProductBySku($searchQuery: String!) {
      products(first: 10, query: $searchQuery, sortKey: CREATED_AT, reverse: true) {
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
        variables: { searchQuery: `sku:${sku} status:active` },
      }),
    })
    
    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] Shopify SKU search error:', response.status, errorText)
      return { success: false, error: `Shopify API error: ${response.status}` }
    }
    
    const data = await response.json()
    
    if (data.errors) {
      console.log('[v0] Shopify GraphQL errors:', data.errors)
      return { success: false, error: data.errors[0]?.message || 'GraphQL error' }
    }
    
    const products = data.data?.products?.edges || []
    
    // Find the first product that actually has a variant with the exact SKU match
    for (const edge of products) {
      const node = edge.node
      const matchingVariant = node.variants.edges.find(
        (v: { node: { sku: string | null } }) => v.node.sku === sku
      )
      
      if (matchingVariant && node.status === 'ACTIVE') {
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
          variants: node.variants.edges.map((varEdge: { node: { id: string; title: string; price: string; compareAtPrice: string | null; sku: string | null; inventoryQuantity: number; inventoryPolicy: string } }) => ({
            id: varEdge.node.id,
            title: varEdge.node.title,
            price: parseFloat(varEdge.node.price),
            compareAtPrice: varEdge.node.compareAtPrice ? parseFloat(varEdge.node.compareAtPrice) : null,
            sku: varEdge.node.sku,
            inventoryQuantity: varEdge.node.inventoryQuantity,
            inventoryPolicy: varEdge.node.inventoryPolicy,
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
        }
      }
    }
  `
  
  try {
    console.log('[v0] Fetching Shopify products from:', shopDomain)
    
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000) // 15 second timeout
    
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
      if (response.status === 401 || response.status === 403) {
        return { success: false, products: [], error: 'Shopify authentication failed. Please check your API credentials.' }
      }
      if (response.status === 404) {
        return { success: false, products: [], error: 'Shopify store not found. Please check your shop domain.' }
      }
      return { success: false, products: [], error: `Shopify API error: ${response.status}` }
    }
    
    const data = await response.json()
    
    if (data.errors) {
      console.log('[v0] Shopify GraphQL errors:', JSON.stringify(data.errors))
      return { success: false, products: [], error: data.errors[0]?.message || 'GraphQL error' }
    }
    
    const productsData = data.data?.products
    
    if (!productsData) {
      return { success: false, products: [], error: 'No products data in response' }
    }
    
    const products: ShopifyProduct[] = productsData.edges.map((edge: any) => {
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
    })
    
    console.log('[v0] Successfully fetched', products.length, 'Shopify products')
    
    return {
      success: true,
      products,
      pageInfo: productsData.pageInfo,
    }
  } catch (error) {
    console.log('[v0] Shopify fetch error:', error)
    if (error instanceof Error) {
      if (error.name === 'AbortError') {
        return { success: false, products: [], error: 'Connection timeout. Unable to reach Shopify endpoint.' }
      }
      if (error.message.includes('fetch failed') || error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED')) {
        return { success: false, products: [], error: 'Unable to connect to Shopify. Please check your shop domain.' }
      }
    }
    return { 
      success: false, 
      products: [], 
      error: error instanceof Error ? error.message : 'Failed to fetch Shopify products' 
    }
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
