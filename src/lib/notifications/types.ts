import 'server-only'

// Provider-agnostic notification abstraction per .ai/NOTIFICATIONS.md — business
// code (OTP flow, status-change hooks) depends only on this interface, never on
// an AiSensy-specific payload shape, so the provider can be swapped later.

export type NotificationCategory =
  | 'otp'
  | 'application_confirmation'
  | 'payment_confirmation'
  | 'status_update'
  | 'application_approved'
  | 'application_rejected'
  | 'document_query'
  | 'pay_now_activation'
  | 'direct_allotment_payment'
  | 'direct_allotment_confirmed'
  | 'stall_interchanged'
  | 'reminder'
  | 'auction_fee_activation'
  | 'auction_final_payment'
  | 'allotment_letter_released'

export type SendTemplateMessageInput = {
  category: NotificationCategory
  campaignOverride?: string

  /** Mobile number with country code, e.g. +919876543210 */
  destination: string
  userName: string

  /** Positional values matching the approved WhatsApp template's variables, in order. */
  templateParams: string[]
  applicationId?: number

  /** When set, the same message is also emailed here (not used for OTP codes). */
  email?: string | null

  /**
   * Value for a template's interactive button, when it has one (e.g. an
   * Authentication template's "Copy Code" button). WhatsApp/Meta requires
   * authentication-template buttons to carry their own parameter separately
   * from the body's templateParams, even when the value is identical (the
   * OTP code) — omitting it causes the send to be rejected with "Button at
   * index 0 ... requires a parameter." Utility/Marketing templates without
   * an interactive button should leave this undefined.
   */
  buttonParam?: string

  /**
   * A document attachment (e.g. the Allotment Letter PDF) for a template
   * with a Document Header component — AiSensy/Meta fetch the file
   * themselves from this URL at send time, which must be reachable with no
   * auth header (see /api/public/allotment-letter/[token]/pdf). Added
   * 2026-11-29 per explicit request to share the letter itself, not just a
   * download link, via WhatsApp. `filename` is what WhatsApp shows as the
   * attachment's name to the recipient.
   */
  media?: { url: string; filename: string }
}

export type SendTemplateMessageResult =
  | { ok: true }
  | { ok: false; error: string }

export interface NotificationService {
  sendTemplateMessage(input: SendTemplateMessageInput): Promise<SendTemplateMessageResult>
}
