'use server'

import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

export interface BidNotificationData {
  itemTitle: string
  itemId: string
  bidPrice: number
  bidderUserId: string
  bidCount?: number
  offerType: 'best_offer' | 'bid'
  expirationTime?: string
}

export async function sendBidNotificationEmail(bid: BidNotificationData): Promise<{ success: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY) {
    console.log('[v0] RESEND_API_KEY not configured, skipping email notification')
    return { success: false, error: 'RESEND_API_KEY not configured' }
  }

  const recipientEmail = 'davemelk@gmail.com'
  const offerTypeLabel = bid.offerType === 'bid' ? 'Auction Bid' : 'Best Offer'
  
  try {
    const { error } = await resend.emails.send({
      from: 'eBay Bid Alerts <onboarding@resend.dev>',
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
