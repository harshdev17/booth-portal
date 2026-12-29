import type { ReactNode } from 'react'

import { Inter, Noto_Sans_Devanagari } from 'next/font/google'

import { ContactSettingsProvider } from '@/context/ContactSettingsContext'
import { LanguageProvider } from '@/context/LanguageContext'
import { getContactSettings } from '@/lib/settings/contact-settings'
import { cn } from '@/lib/utils'

const inter = Inter({ subsets: ['latin'], variable: '--font-public-inter' })
const notoSansDevanagari = Noto_Sans_Devanagari({ subsets: ['devanagari'], variable: '--font-public-devanagari' })

/**
 * Deliberately OUTSIDE the (public) route group — that group's own
 * layout.tsx redirects here whenever Public Site Maintenance Mode is on
 * (see src/lib/settings/site-mode.ts), and wrapping this page in that same
 * layout would redirect it to itself in an infinite loop. Provides only the
 * two contexts ComingSoonView actually uses (language switcher, phone/email)
 * — not the full public chrome (header/footer/chatbot/modals), which would
 * defeat the point of a standalone holding page.
 */
const ComingSoonLayout = async ({ children }: { children: ReactNode }) => {
  const contactSettings = await getContactSettings()

  return (
    <ContactSettingsProvider settings={contactSettings}>
      <LanguageProvider>
        <div className={cn('kdb-public w-full min-w-0 flex-1', inter.variable, notoSansDevanagari.variable)}>{children}</div>
      </LanguageProvider>
    </ContactSettingsProvider>
  )
}

export default ComingSoonLayout
