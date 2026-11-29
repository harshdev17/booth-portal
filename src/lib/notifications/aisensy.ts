import 'server-only'

import type { NotificationCategory, NotificationService, SendTemplateMessageInput, SendTemplateMessageResult } from '@/lib/notifications/types'

// AiSensy WhatsApp Business API adapter.
//
// Each NotificationCategory maps to one pre-approved AiSensy campaign
// (Manage > Template Message, approved by Meta, then wrapped in a "Live"
// API Campaign in AiSensy). The campaign names below are configured via
// environment variables, NOT hardcoded, because these campaigns do not
// exist yet — KDB/the developer must create and get each template approved
// in the AiSensy dashboard first (this can take anywhere from ~2 minutes to
// 24 hours per Meta's review), then set the corresponding env var to the
// exact campaign name shown in AiSensy. See .ai/NOTIFICATIONS.md.
//
// API reference: POST https://backend.aisensy.com/campaign/t1/api/v2
// https://wiki.aisensy.com/en/articles/11501889-api-reference-docs

const AISENSY_ENDPOINT = 'https://backend.aisensy.com/campaign/t1/api/v2'

// Native fetch has no default timeout — confirmed live (2026-11-15): when
// AiSensy's own API was slow/unresponsive, a single POST /api/applications/status
// request (which calls this on OTP request) hung for ~581 seconds instead of
// failing, which the browser gave up on long before the server did, showing
// as "Server Busy, Reconnecting" with normal CPU/memory the whole time (the
// process was idle, just waiting on a stalled socket to a third party — not
// a resource or DB problem at all). See .ai/CHANGELOG.md 2026-11-15.
const AISENSY_REQUEST_TIMEOUT_MS = 15_000

const CAMPAIGN_ENV_VAR: Record<NotificationCategory, string> = {
  otp: 'AISENSY_CAMPAIGN_OTP',
  application_confirmation: 'AISENSY_CAMPAIGN_APPLICATION_CONFIRMATION',
  payment_confirmation: 'AISENSY_CAMPAIGN_PAYMENT_CONFIRMATION',
  status_update: 'AISENSY_CAMPAIGN_STATUS_UPDATE',
  application_approved: 'AISENSY_CAMPAIGN_APPLICATION_APPROVED',
  application_rejected: 'AISENSY_CAMPAIGN_APPLICATION_REJECTED',
  document_query: 'AISENSY_CAMPAIGN_DOCUMENT_QUERY',
  pay_now_activation: 'AISENSY_CAMPAIGN_PAY_NOW_ACTIVATION',
  direct_allotment_payment: 'AISENSY_CAMPAIGN_DIRECT_ALLOTMENT_PAYMENT',
  direct_allotment_confirmed: 'AISENSY_CAMPAIGN_DIRECT_ALLOTMENT_CONFIRMED',
  stall_interchanged: 'AISENSY_CAMPAIGN_STALL_INTERCHANGED',
  reminder: 'AISENSY_CAMPAIGN_REMINDER',
  auction_fee_activation: 'AISENSY_CAMPAIGN_AUCTION_FEE_ACTIVATION',
  auction_final_payment: 'AISENSY_CAMPAIGN_AUCTION_FINAL_PAYMENT',
  allotment_letter_released: 'AISENSY_CAMPAIGN_ALLOTMENT_LETTER_RELEASED'
}

function getCampaignName(category: NotificationCategory): string | null {
  // No special-case here: 'payment_confirmation' with no explicit
  // campaignOverride is always the registration fee (notifyPaymentSuccess),
  // which must use its own AISENSY_CAMPAIGN_PAYMENT_CONFIRMATION template —
  // never AISENSY_ALLOTMENT_PAYMENT_CONFIRMATION, which is the
  // allotment/auction-fee-specific template and is always passed explicitly
  // as campaignOverride by notifyAllotmentPaymentSuccess/
  // notifyAuctionFeePaymentSuccess, so it never needs to appear here. A
  // stale fallback to it here previously sent the wrong (allotment-themed)
  // WhatsApp message for a plain registration fee payment whenever
  // AISENSY_CAMPAIGN_PAYMENT_CONFIRMATION itself wasn't set (2026-11-20).
  if (category === 'pay_now_activation') {
    return (
      process.env.AISENSY_CAMPAIGN_DRAW_PAYMENT_ACTIVATION ||
      process.env.AISENSY_CAMPAIGN_PAY_NOW_ACTIVATION ||
      null
    )
  }

  if (category === 'direct_allotment_payment') {
    return (
      process.env.AISENSY_CAMPAIGN_DIRECT_ALLOTMENT_PAYMENT ||
      process.env.AISENSY_CAMPAIGN_DRAW_PAYMENT_ACTIVATION ||
      process.env.AISENSY_CAMPAIGN_PAY_NOW_ACTIVATION ||
      null
    )
  }

  if (category === 'application_approved') {
    // Falls back to the Status Update campaign (which already covers an
    // "Approved" status label) until AISENSY_CAMPAIGN_APPLICATION_APPROVED's
    // own dedicated template — carrying the "next process" wording — is
    // submitted and approved in the AiSensy dashboard.
    return (
      process.env.AISENSY_CAMPAIGN_APPLICATION_APPROVED ||
      process.env.AISENSY_CAMPAIGN_STATUS_UPDATE ||
      null
    )
  }

  if (category === 'application_rejected') {
    // No safe fallback: the rejection REASON is this template's whole point,
    // and status_update's approved wording has no variable for it — sending
    // through status_update would silently drop the reason. Until its own
    // template is approved, this intentionally returns null so the send
    // fails safely (logged, not thrown) instead of going out with the wrong
    // wording.
    return process.env.AISENSY_CAMPAIGN_APPLICATION_REJECTED || null
  }

  if (category === 'direct_allotment_confirmed') {
    return (
      process.env.AISENSY_CAMPAIGN_ZERO_FEE_ALLOTMENT ||
      process.env.AISENSY_CAMPAIGN_DIRECT_ALLOTMENT_CONFIRMED ||
      process.env.AISENSY_CAMPAIGN_STATUS_UPDATE ||
      null
    )
  }

  if (category === 'stall_interchanged') {
    // Falls back to the Direct Allotment Confirmed / Status Update campaigns
    // until AISENSY_CAMPAIGN_STALL_INTERCHANGED's own dedicated template is
    // submitted and approved in the AiSensy dashboard (see .ai/NOTIFICATIONS.md
    // and interchange-stalls.ts for the drafted template text to submit).
    return (
      process.env.AISENSY_CAMPAIGN_STALL_INTERCHANGED ||
      process.env.AISENSY_CAMPAIGN_DIRECT_ALLOTMENT_CONFIRMED ||
      process.env.AISENSY_CAMPAIGN_STATUS_UPDATE ||
      null
    )
  }

  if (category === 'allotment_letter_released') {
    // Falls back to Status Update (a generic "your application status
    // changed, check the link" template) until
    // AISENSY_CAMPAIGN_ALLOTMENT_LETTER_RELEASED's own dedicated template
    // (see the wording drafted 2026-11-28 in .ai/CHANGELOG.md) is submitted
    // and approved in the AiSensy dashboard.
    return (
      process.env.AISENSY_CAMPAIGN_ALLOTMENT_LETTER_RELEASED ||
      process.env.AISENSY_CAMPAIGN_STATUS_UPDATE ||
      null
    )
  }

  return process.env[CAMPAIGN_ENV_VAR[category]] || null
}

export class AiSensyNotificationService implements NotificationService {
  async sendTemplateMessage(input: SendTemplateMessageInput): Promise<SendTemplateMessageResult> {
    const apiKey = process.env.AISENSY_API_KEY

    if (!apiKey) {
      return { ok: false, error: 'AISENSY_API_KEY is not configured.' }
    }

    const campaignName = input.campaignOverride || getCampaignName(input.category)

    if (!campaignName) {
      return {
        ok: false,
        error: `No AiSensy campaign configured for category "${input.category}".`
      }
    }

    const cleanDestination = input.destination.replace(/\D/g, '')

    try {
      const response = await fetch(AISENSY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(AISENSY_REQUEST_TIMEOUT_MS),
        body: JSON.stringify({
          apiKey,
          campaignName,
          destination: cleanDestination,
          userName: input.userName,
          templateParams: input.templateParams,
          ...(input.media ? { media: { url: input.media.url, filename: input.media.filename } } : {}),
          ...(input.buttonParam
            ? {
                buttons: [
                  {
                    type: 'button',
                    sub_type: 'URL',
                    index: 0,
                    parameters: [{ type: 'text', text: input.buttonParam }]
                  }
                ]
              }
            : {})
        })
      })

      if (!response.ok) {
        const body = await response.text().catch(() => '')

        return { ok: false, error: `AiSensy request failed (${response.status}): ${body.slice(0, 300)}` }
      }

      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Unknown error contacting AiSensy.' }
    }
  }
}
