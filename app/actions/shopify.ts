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
  const apiKey = process.env.SHOPIFY_API_KEY
  const apiSecretKey = process.env.SHOPIFY_API_SECRET_KEY
  
  if (!shopDomain || !apiKey || !apiSecretKey) {
    return null
  }
  
  return { shopDomain, apiKey, apiSecretKey }
}

export async function getShopifyProducts(first: number = 25, after?: string): Promise<ShopifyInventoryResponse> {
  await getUserId() // Ensure user is authenticated
  
  const credentials = getShopifyCredentials()
  
  if (!credentials) {
    return { success: false, products: [], error: 'Shopify credentials not configured' }
  }
  
  const { shopDomain, apiSecretKey } = credentials
  
  // Use Shopify Admin API with GraphQL
  // The API secret key (shpss_) is used as the access token for custom apps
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
  
  try {
    console.log('[v0] Fetching Shopify products from:', shopDomain)
    
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000) // 15 second timeout
    
    const response = await fetch(`https://${shopDomain}/admin/api/2024-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': apiSecretKey,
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
  
  const { shopDomain, apiSecretKey } = credentials
  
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
        'X-Shopify-Access-Token': apiSecretKey,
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
