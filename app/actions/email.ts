'use server'

import { Resend } from 'resend'
import { auth } from '@/lib/auth'
import { headers } from 'next/headers'
import { findShopifyProductBySku } from './shopify'
import { db } from '@/lib/db'
import { user as userTable } from '@/lib/db/schema'

const resend = new Resend(process.env.RESEND_API_KEY)

/**
 * The "from" address for notification emails.
 *
 * IMPORTANT: Resend's shared `onboarding@resend.dev` sender can ONLY deliver to
 * the email address that owns the Resend account (e.g. davemelk@gmail.com).
 * That is why allowlisted users never receive notifications. To send to ALL
 * users, verify your own domain in Resend (https://resend.com/domains) and set
 * RESEND_FROM_EMAIL to an address on that domain, e.g.
 *   RESEND_FROM_EMAIL="eBay Bid Alerts <alerts@yourdomain.com>"
 */
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'eBay Bid Alerts <onboarding@resend.dev>'

export interface BidNotificationData {
  itemTitle: string
  itemId: string
  itemSku: string | null
  bidPrice: number
  bidderUserId: string
  bidCount?: number
  offerType: 'best_offer' | 'bid'
  expirationTime?: string
}

export interface ShopifyMatchInfo {
  productTitle: string
  productId: string
  price: number
  cost: number | null
  inventoryQuantity: number
}

/**
 * Build the subject + HTML for a new-bid notification email. When `matchInfo`
 * is provided, the matched Shopify product (and estimated profit) is included.
 */
function renderBidEmail(
  bid: BidNotificationData,
  matchInfo: ShopifyMatchInfo | null,
): { subject: string; html: string } {
  const offerTypeLabel = bid.offerType === 'bid' ? 'Auction Bid' : 'Best Offer'
  const subject = matchInfo
    ? `SKU Match! $${bid.bidPrice.toFixed(2)} ${offerTypeLabel} on ${bid.itemTitle.substring(0, 40)}...`
    : `New ${offerTypeLabel}: $${bid.bidPrice.toFixed(2)} on ${bid.itemTitle.substring(0, 50)}...`

  const profitInfo =
    matchInfo && matchInfo.cost !== null
      ? `<tr>
          <td style="padding: 8px 0; color: #6b7280;">Est. Profit:</td>
          <td style="padding: 8px 0; font-weight: bold; color: ${bid.bidPrice - matchInfo.cost > 0 ? '#059669' : '#dc2626'};">
            $${(bid.bidPrice - matchInfo.cost).toFixed(2)}
          </td>
         </tr>`
      : ''

  const shopifySection = matchInfo
    ? `<div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border: 2px solid #10b981;">
          <h3 style="margin-top: 0; color: #065f46;">Matched Shopify Product</h3>
          <p style="margin: 0 0 10px 0; font-weight: bold;">${matchInfo.productTitle}</p>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 8px 0; color: #6b7280;">Shopify Price:</td>
              <td style="padding: 8px 0;">$${matchInfo.price.toFixed(2)}</td>
            </tr>
            ${
              matchInfo.cost !== null
                ? `<tr>
              <td style="padding: 8px 0; color: #6b7280;">Cost:</td>
              <td style="padding: 8px 0;">$${matchInfo.cost.toFixed(2)}</td>
            </tr>`
                : ''
            }
            ${profitInfo}
            <tr>
              <td style="padding: 8px 0; color: #6b7280;">Inventory:</td>
              <td style="padding: 8px 0;">${matchInfo.inventoryQuantity} in stock</td>
            </tr>
          </table>
        </div>`
    : ''

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #7c3aed;">${matchInfo ? 'SKU Match Found - ' : ''}New eBay ${offerTypeLabel}${matchInfo ? '!' : ' Received!'}</h2>

      <div style="background: #f5f3ff; padding: 20px; border-radius: 8px; margin: 20px 0;">
        <h3 style="margin-top: 0; color: #1f2937;">eBay Listing</h3>
        <p style="margin: 0 0 10px 0; font-weight: bold;">${bid.itemTitle}</p>

        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 8px 0; color: #6b7280;">Bid Amount:</td>
            <td style="padding: 8px 0; font-weight: bold; color: #059669; font-size: 1.25rem;">$${bid.bidPrice.toFixed(2)}</td>
          </tr>
          ${
            bid.itemSku
              ? `<tr>
            <td style="padding: 8px 0; color: #6b7280;">SKU:</td>
            <td style="padding: 8px 0; font-family: monospace;">${bid.itemSku}</td>
          </tr>`
              : ''
          }
          <tr>
            <td style="padding: 8px 0; color: #6b7280;">Offer Type:</td>
            <td style="padding: 8px 0;">${offerTypeLabel}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #6b7280;">Buyer:</td>
            <td style="padding: 8px 0;">${bid.bidderUserId || 'Unknown'}</td>
          </tr>
          ${
            bid.bidCount
              ? `<tr>
            <td style="padding: 8px 0; color: #6b7280;">Total Bids:</td>
            <td style="padding: 8px 0;">${bid.bidCount}</td>
          </tr>`
              : ''
          }
          ${
            bid.expirationTime
              ? `<tr>
            <td style="padding: 8px 0; color: #6b7280;">Expires:</td>
            <td style="padding: 8px 0;">${new Date(bid.expirationTime).toLocaleString()}</td>
          </tr>`
              : ''
          }
        </table>
      </div>

      ${shopifySection}

      <p style="color: #6b7280; font-size: 0.875rem;">
        <a href="https://www.ebay.com/itm/${bid.itemId}" style="color: #7c3aed;">View on eBay</a>
      </p>

      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
      <p style="color: #9ca3af; font-size: 0.75rem;">
        This notification was sent from your eBay Best Offer Automation app.
      </p>
    </div>
  `

  return { subject, html }
}

/**
 * Notify EVERY registered user of a new bid/offer. Intended to be called
 * server-side (e.g. from the eBay notifications webhook) so alerts are
 * delivered regardless of who currently has the app open. Failures for one
 * recipient never block the others.
 */
export async function sendBidNotificationToAllUsers(
  bid: BidNotificationData,
  matchInfo: ShopifyMatchInfo | null = null,
): Promise<{ success: boolean; sent: number; failed: number; error?: string }> {
  if (!process.env.RESEND_API_KEY) {
    console.log('[v0] RESEND_API_KEY not configured, skipping bid notifications')
    return { success: false, sent: 0, failed: 0, error: 'RESEND_API_KEY not configured' }
  }

  const recipients = await db.select({ email: userTable.email }).from(userTable)
  const emails = recipients.map((r) => r.email).filter((e): e is string => !!e)

  if (emails.length === 0) {
    return { success: true, sent: 0, failed: 0 }
  }

  const { subject, html } = renderBidEmail(bid, matchInfo)

  const results = await Promise.allSettled(
    emails.map((email) =>
      resend.emails.send({ from: FROM_EMAIL, to: [email], subject, html }).then((res) => {
        if (res.error) throw new Error(res.error.message)
        return res
      }),
    ),
  )

  const sent = results.filter((r) => r.status === 'fulfilled').length
  const failed = results.length - sent
  if (failed > 0) {
    console.error(`[v0] Bid notification: ${sent} sent, ${failed} failed for item ${bid.itemId}`)
  } else {
    console.log(`[v0] Bid notification sent to ${sent} user(s) for item ${bid.itemId}`)
  }

  return { success: failed === 0, sent, failed }
}

// Send email only if bid SKU matches a Shopify product, to the logged-in user
export async function sendBidNotificationIfMatched(bid: BidNotificationData): Promise<{ 
  success: boolean
  matched: boolean
  error?: string 
  shopifyProduct?: ShopifyMatchInfo
}> {
  // Check if SKU exists
  if (!bid.itemSku) {
    return { success: false, matched: false, error: 'No SKU on bid' }
  }
  
  // Check Shopify for SKU match
  const shopifyResult = await findShopifyProductBySku(bid.itemSku)
  
  if (!shopifyResult.success || !shopifyResult.product) {
    return { success: true, matched: false } // No match, but not an error
  }
  
  const shopifyProduct = shopifyResult.product
  const matchingVariant = shopifyProduct.variants.find(v => v.sku === bid.itemSku)
  
  if (!matchingVariant) {
    return { success: true, matched: false }
  }
  
  const matchInfo: ShopifyMatchInfo = {
    productTitle: shopifyProduct.title,
    productId: shopifyProduct.id,
    price: matchingVariant.price,
    cost: matchingVariant.cost ?? null,
    inventoryQuantity: matchingVariant.inventoryQuantity,
  }
  
  // Get logged-in user's email
  const session = await auth.api.getSession({ headers: await headers() })
  
  if (!session?.user?.email) {
    return { success: false, matched: true, error: 'User not logged in or no email', shopifyProduct: matchInfo }
  }
  
  if (!process.env.RESEND_API_KEY) {
    console.log('[v0] RESEND_API_KEY not configured, skipping email notification')
    return { success: false, matched: true, error: 'RESEND_API_KEY not configured', shopifyProduct: matchInfo }
  }

  const recipientEmail = session.user.email
  const offerTypeLabel = bid.offerType === 'bid' ? 'Auction Bid' : 'Best Offer'
  
  // Calculate potential profit if cost is available
  const profitInfo = matchInfo.cost !== null 
    ? `<tr>
        <td style="padding: 8px 0; color: #6b7280;">Est. Profit:</td>
        <td style="padding: 8px 0; font-weight: bold; color: ${bid.bidPrice - matchInfo.cost > 0 ? '#059669' : '#dc2626'};">
          $${(bid.bidPrice - matchInfo.cost).toFixed(2)}
        </td>
       </tr>`
    : ''
  
  try {
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: [recipientEmail],
      subject: `SKU Match! $${bid.bidPrice.toFixed(2)} ${offerTypeLabel} on ${bid.itemTitle.substring(0, 40)}...`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #7c3aed;">SKU Match Found - New eBay ${offerTypeLabel}!</h2>
          
          <div style="background: #f5f3ff; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="margin-top: 0; color: #1f2937;">eBay Listing</h3>
            <p style="margin: 0 0 10px 0; font-weight: bold;">${bid.itemTitle}</p>
            
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Bid Amount:</td>
                <td style="padding: 8px 0; font-weight: bold; color: #059669; font-size: 1.25rem;">$${bid.bidPrice.toFixed(2)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">SKU:</td>
                <td style="padding: 8px 0; font-family: monospace; background: #e5e7eb; padding: 4px 8px; border-radius: 4px;">${bid.itemSku}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Offer Type:</td>
                <td style="padding: 8px 0;">${offerTypeLabel}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Buyer:</td>
                <td style="padding: 8px 0;">${bid.bidderUserId || 'Unknown'}</td>
              </tr>
              ${bid.bidCount ? `
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Total Bids:</td>
                <td style="padding: 8px 0;">${bid.bidCount}</td>
              </tr>
              ` : ''}
              ${bid.expirationTime ? `
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Expires:</td>
                <td style="padding: 8px 0;">${new Date(bid.expirationTime).toLocaleString()}</td>
              </tr>
              ` : ''}
            </table>
          </div>
          
          <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border: 2px solid #10b981;">
            <h3 style="margin-top: 0; color: #065f46;">Matched Shopify Product</h3>
            <p style="margin: 0 0 10px 0; font-weight: bold;">${matchInfo.productTitle}</p>
            
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Shopify Price:</td>
                <td style="padding: 8px 0;">$${matchInfo.price.toFixed(2)}</td>
              </tr>
              ${matchInfo.cost !== null ? `
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Cost:</td>
                <td style="padding: 8px 0;">$${matchInfo.cost.toFixed(2)}</td>
              </tr>
              ` : ''}
              ${profitInfo}
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Inventory:</td>
                <td style="padding: 8px 0;">${matchInfo.inventoryQuantity} in stock</td>
              </tr>
            </table>
          </div>
          
          <p style="color: #6b7280; font-size: 0.875rem;">
            <a href="https://www.ebay.com/itm/${bid.itemId}" style="color: #7c3aed;">View on eBay</a>
          </p>
          
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
          <p style="color: #9ca3af; font-size: 0.75rem;">
            This notification was sent from your eBay Best Offer Automation app because a bid SKU matched your Shopify inventory.
          </p>
        </div>
      `,
    })

    if (error) {
      console.error('[v0] Error sending bid notification email:', error)
      return { success: false, matched: true, error: error.message, shopifyProduct: matchInfo }
    }

    console.log(`[v0] SKU match email sent to ${recipientEmail} for SKU ${bid.itemSku}`)
    return { success: true, matched: true, shopifyProduct: matchInfo }
  } catch (err) {
    console.error('[v0] Failed to send bid notification email:', err)
    return { success: false, matched: true, error: err instanceof Error ? err.message : 'Unknown error', shopifyProduct: matchInfo }
  }
}

// Legacy function for backward compatibility (sends to hardcoded email)
export async function sendBidNotificationEmail(bid: Omit<BidNotificationData, 'itemSku'>): Promise<{ success: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY) {
    console.log('[v0] RESEND_API_KEY not configured, skipping email notification')
    return { success: false, error: 'RESEND_API_KEY not configured' }
  }

  const recipientEmail = 'davemelk@gmail.com'
  const offerTypeLabel = bid.offerType === 'bid' ? 'Auction Bid' : 'Best Offer'
  
  try {
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: [recipientEmail],
      subject: `New ${offerTypeLabel}: $${bid.bidPrice.toFixed(2)} on ${bid.itemTitle.substring(0, 50)}...`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #7c3aed;">New eBay ${offerTypeLabel} Received!</h2>
          
          <div style="background: #f5f3ff; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="margin-top: 0; color: #1f2937;">${bid.itemTitle}</h3>
            
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Offer Amount:</td>
                <td style="padding: 8px 0; font-weight: bold; color: #059669; font-size: 1.25rem;">$${bid.bidPrice.toFixed(2)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Offer Type:</td>
                <td style="padding: 8px 0;">${offerTypeLabel}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Buyer:</td>
                <td style="padding: 8px 0;">${bid.bidderUserId || 'Unknown'}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Item ID:</td>
                <td style="padding: 8px 0;">${bid.itemId}</td>
              </tr>
              ${bid.bidCount ? `
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Total Bids:</td>
                <td style="padding: 8px 0;">${bid.bidCount}</td>
              </tr>
              ` : ''}
              ${bid.expirationTime ? `
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Expires:</td>
                <td style="padding: 8px 0;">${new Date(bid.expirationTime).toLocaleString()}</td>
              </tr>
              ` : ''}
            </table>
          </div>
          
          <p style="color: #6b7280; font-size: 0.875rem;">
            <a href="https://www.ebay.com/itm/${bid.itemId}" style="color: #7c3aed;">View on eBay</a>
          </p>
          
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
          <p style="color: #9ca3af; font-size: 0.75rem;">
            This notification was sent from your eBay Best Offer Automation app.
          </p>
        </div>
      `,
    })

    if (error) {
      console.error('[v0] Error sending bid notification email:', error)
      return { success: false, error: error.message }
    }

    console.log(`[v0] Bid notification email sent to ${recipientEmail} for item ${bid.itemId}`)
    return { success: true }
  } catch (err) {
    console.error('[v0] Failed to send bid notification email:', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}
