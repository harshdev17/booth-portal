import type { ReactNode } from 'react'

import { Inter, Noto_Sans_Devanagari } from 'next/font/google'
import { redirect } from 'next/navigation'

import CorrigendumNoticeModal from '@/components/public/CorrigendumNoticeModal'
import FloatingChatbot from '@/components/public/FloatingChatbot'
import FloatingContactButtons from '@/components/public/FloatingContactButtons'
import LanguagePreferenceModal from '@/components/public/LanguagePreferenceModal'
import { AuctionPaymentLinkProvider } from '@/context/AuctionPaymentLinkContext'
import { ContactSettingsProvider } from '@/context/ContactSettingsContext'
import { LanguageProvider } from '@/context/LanguageContext'
import { getCorrigendumNoticeData } from '@/lib/homepage/corrigendum-notice'
import { getSiteNoticeBanners } from '@/lib/homepage/site-notice-banners'
import { getAuctionPaymentSettings } from '@/lib/settings/auction-payment'
import { getContactSettings } from '@/lib/settings/contact-settings'
import { getSiteModeSettings } from '@/lib/settings/site-mode'
import { cn } from '@/lib/utils'

const inter = Inter({ subsets: ['latin'], variable: '--font-public-inter' })
const notoSansDevanagari = Noto_Sans_Devanagari({ subsets: ['devanagari'], variable: '--font-public-devanagari' })

/**
 * Public site layout — visually and structurally independent of the admin
 * shell. Does not reuse Sidebar/Header/Footer from src/components/layout
 * (those are the admin panel's operational chrome); the public site has its
 * own header/footer matching the approved landing-page design (see
 * .ai/landing-page-design/index.html) — see src/components/public/*.
 */
const PublicLayout = async ({ children }: { children: ReactNode }) => {
  const [contactSettings, corrigendumNotice, noticeBanners, auctionPaymentSettings, siteMode] = await Promise.all([
    getContactSettings(),
    getCorrigendumNoticeData(),
    getSiteNoticeBanners(),
    getAuctionPaymentSettings(),
    getSiteModeSettings()
  ])

  // Public Site Maintenance Mode (admin-toggled, src/lib/settings/site-mode.ts)
  // — scoped to ONLY this (public) route group, unlike COMING_SOON_MODE in
  // src/proxy.ts which blocks everything including /admin with no
  // exceptions. /admin and /police have their own separate layout trees, so
  // they're never reached by this redirect at all. /coming-soon itself
  // lives outside this route group specifically so this check can never
  // redirect it to itself.
  if (siteMode.comingSoonEnabled) {
    redirect('/coming-soon')
  }

  return (
    <ContactSettingsProvider settings={contactSettings}>
      <AuctionPaymentLinkProvider showInHeader={auctionPaymentSettings.showInHeader}>
        <LanguageProvider>
          <div className={cn('kdb-public w-full min-w-0 flex-1', inter.variable, notoSansDevanagari.variable)}>
            <LanguagePreferenceModal />
            <CorrigendumNoticeModal {...corrigendumNotice} banners={noticeBanners} />
            {children}
            <FloatingContactButtons />
            <FloatingChatbot />
          </div>
        </LanguageProvider>
      </AuctionPaymentLinkProvider>
    </ContactSettingsProvider>
  )
}

export default PublicLayout
