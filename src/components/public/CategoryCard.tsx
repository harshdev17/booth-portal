import { useLayoutEffect, useRef, useState } from 'react'

import Link from 'next/link'

import {
  ArmchairIcon,
  FileTextIcon,
  HeartHandshakeIcon,
  LandmarkIcon,
  MegaphoneIcon,
  PaletteIcon,
  ShoppingBagIcon,
  SparklesIcon,
  StoreIcon,
  TrophyIcon,
  UsersIcon,
  UtensilsCrossedIcon,
  type LucideIcon
} from 'lucide-react'

import { useLanguage } from '@/context/LanguageContext'
import { formatDate } from '@/lib/format-date'
import { getCategoryGuideline } from '@/lib/content/category-guidelines'

export type CategoryCardData = {
  slug: string
  name: string
  nameHi: string | null
  description: string | null
  descriptionHi: string | null
  selectionMethod: 'draw' | 'manual' | 'auction' | 'tender' | 'application_fee'
  displayIndex: number
  badgeLabel: string
  feePaise: number | null
  feeBasePaise: number | null
  gstPercent: number | null
  allotmentAmountPaise: number | null
  allotmentAmountNote: string | null
  allotmentAmountNoteHi: string | null
  availableShopsCount: number
  isApplicationClosed: boolean

  /** When set, "Apply Now" links straight here (an external Google Form) instead of this app's own /apply/[slug] form — migration 0096. */
  externalApplyUrl: string | null

  /** Admin-uploaded PDF served via /api/category-documents/[key] — drives the "View Details (PDF)" button. */
  pdfPath: string | null

  /** Plain admin-entered booth count, shown only when set — not every category configures this. */
  totalBooths: number | null

  /** Plain display date (YYYY-MM-DD from MySQL), shown only when set. */
  lastDate: string | null
}

// Solid coloured circle + white glyph per category, matching the home-page
// reference design. `color` also tints the index badge.
const CATEGORY_ICON_MAP: Record<string, { Icon: LucideIcon; color: string }> = {
  'ngos-social-organizations': { Icon: UsersIcon, color: 'bg-green-600' },
  'refreshment-stalls': { Icon: UtensilsCrossedIcon, color: 'bg-blue-600' },
  'self-help-groups': { Icon: HeartHandshakeIcon, color: 'bg-pink-600' },
  'artisan-card-holders': { Icon: PaletteIcon, color: 'bg-orange-600' },
  'national-awardees': { Icon: TrophyIcon, color: 'bg-purple-600' },
  'special-art-craft': { Icon: SparklesIcon, color: 'bg-amber-600' },
  'wooden-craft-carpets': { Icon: ArmchairIcon, color: 'bg-yellow-700' },
  'govt-departments': { Icon: LandmarkIcon, color: 'bg-slate-700' },
  'khadi-other-reserved': { Icon: ShoppingBagIcon, color: 'bg-red-600' },
  'brand-promotions': { Icon: MegaphoneIcon, color: 'bg-teal-600' }
}

const DEFAULT_CATEGORY_ICON = { Icon: StoreIcon, color: 'bg-[#0d3b66]' }

// These six categories use the same public-facing wording supplied by KDB.
// Their internal selection_method may differ, but the card must accurately
// communicate that direct allotment or a draw can be used after review.
const DIRECT_OR_DRAW_CATEGORY_SLUGS = new Set([
  'ngos-social-organizations',
  'self-help-groups',
  'artisan-card-holders',
  'national-awardees',
  'special-art-craft',
  'wooden-craft-carpets'
])

const DIRECT_OR_DRAW_LABEL = {
  en: 'Direct Allotment / Draw (Please read all the guidelines carefully before applying online.)',
  hi: 'सीधा आबंटन / ड्रॉ के माध्यम से (ऑनलाइन आवेदन करने से पहले कृपया सभी दिशा-निर्देश ध्यानपूर्वक पढ़ें।)'
}

// Selection-method display text per language — matches the terminology used
// in the authoritative per-category content the user supplied (e.g. "ड्रॉ के
// ज़रिए / कुरुक्षेत्र डेवलपमेंट बोर्ड द्वारा निर्धारित" for manual/draw
// categories, "ड्रॉ के ज़रिए" for auction, "प्रतिस्पर्धी निविदा" for tender).
const SELECTION_METHOD_LABEL: Record<CategoryCardData['selectionMethod'], { hi: string; en: string }> = {
  draw: { hi: 'ड्रॉ के ज़रिए', en: 'Through Draw' },
  manual: { hi: 'कुरुक्षेत्र डेवलपमेंट बोर्ड द्वारा निर्धारित', en: 'As decided by Kurukshetra Development Board' },
  auction: { hi: 'ड्रॉ के ज़रिए', en: 'Through Draw' },
  tender: { hi: 'प्रतिस्पर्धी निविदा के माध्यम से', en: 'Through Competitive Tender' },
  application_fee: { hi: 'आवेदन शुल्क के आधार पर', en: 'Based on Application Fee' }
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN')}`
}

const CategoryCard = ({ category }: { category: CategoryCardData }) => {
  const { lang } = useLanguage()

  const { Icon, color } = CATEGORY_ICON_MAP[category.slug] ?? DEFAULT_CATEGORY_ICON

  const title = lang === 'hi' ? (category.nameHi || category.name) : category.name

  const languageKey = lang === 'hi' ? 'hi' : 'en'

  const methodLabel = DIRECT_OR_DRAW_CATEGORY_SLUGS.has(category.slug)
    ? DIRECT_OR_DRAW_LABEL[languageKey]
    : (getCategoryGuideline(category.slug)?.selectionMethod?.[languageKey] ??
      SELECTION_METHOD_LABEL[category.selectionMethod][languageKey])

  const allotmentNote = lang === 'hi'
    ? (category.allotmentAmountNoteHi?.trim() || category.allotmentAmountNote?.trim() || null)
    : (category.allotmentAmountNote?.trim() || category.allotmentAmountNoteHi?.trim() || null)

  const allotmentText =
    allotmentNote
      ? allotmentNote
      : category.allotmentAmountPaise !== null
        ? category.allotmentAmountPaise === 0
          ? lang === 'hi'
            ? 'निःशुल्क बूथ/स्टॉल'
            : 'Free Booth/Stall'
          : `${formatRupees(category.allotmentAmountPaise)}${lang === 'hi' ? ' (जीएसटी सहित)' : ' (including GST)'}`
        : (lang === 'hi' ? 'शीघ्र घोषित की जाएगी' : 'To be announced')

  // "(including GST)"/"(Non-Refundable)" are appended to every actual fee
  // amount shown — the displayed figure already includes GST, and the fee is
  // never returned regardless of application outcome (see every category's
  // own guideline text) — but not to "Not Applicable"/"लागू नहीं", since
  // there is no fee there to qualify.
  const feeGstSuffix = lang === 'hi' ? ' (जीएसटी सहित)' : ' (including GST)'
  const feeNonRefundableSuffix = lang === 'hi' ? ' (गैर-वापसी योग्य)' : ' (Non-Refundable)'

  const feeText =
    category.feePaise === null || category.feePaise === 0
      ? lang === 'hi'
        ? 'लागू नहीं'
        : 'Not Applicable'
      : category.feeBasePaise !== null && category.gstPercent !== null && category.gstPercent > 0
        ? `${formatRupees(category.feeBasePaise)}/- + ${category.gstPercent}% GST = ${formatRupees(category.feePaise)}/-${feeNonRefundableSuffix}`
        : `${formatRupees(category.feePaise)}/-${feeGstSuffix}${feeNonRefundableSuffix}`

  return (
    <div className='group relative flex h-full flex-col rounded-2xl border border-[#ebe4db] bg-white/95 p-6 shadow-xs transition-all duration-300 hover:-translate-y-1.5 hover:border-[var(--kdb-primary)]/40 hover:shadow-xl backdrop-blur-xs'>
      {/* Icon */}
      <div className='mb-4 inline-flex w-fit'>
        <div
          className={`flex size-14 shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-4 ring-white transition duration-300 group-hover:scale-105 ${color}`}
        >
          <Icon className='size-7' strokeWidth={2} aria-hidden='true' />
        </div>
      </div>

      {/* Title — badgeLabel is computed server-side (views/public/home/index.tsx)
          from category identity (Refreshment/Sweets only share "N(A)"/"N(B)"),
          not from raw card position. */}
      <h3 className='mb-2 flex items-baseline gap-1.5 text-xl font-black leading-snug text-[#072448] transition-colors group-hover:text-[var(--kdb-primary)]'>
        <span className='shrink-0 text-base font-black text-[#072448]'>{category.badgeLabel}.</span>
        <span>{title}</span>
      </h3>

      {/* Available shops count — hidden per explicit request (2026-11-26);
          category.availableShopsCount is still computed/passed in, just not
          rendered, so it can be turned back on by restoring this block. */}

      {/* Key facts */}
      <dl className='mb-4 flex flex-col gap-3 border-y border-[#f0eae1] py-4 text-sm'>
        <div>
          <dt className='text-xs font-extrabold tracking-wide text-[#b8761b] uppercase'>
            {lang === 'hi' ? 'बूथ/स्टॉल आबंटन का तरीका' : 'Allotment Method'}
          </dt>
          <dd className='text-base font-bold text-[#072448]'>{methodLabel}</dd>
        </div>
        <div>
          <dt className='text-xs font-extrabold tracking-wide text-[#b8761b] uppercase'>
            {lang === 'hi' ? 'बूथ/स्टॉल आबंटन राशि' : 'Allotment Amount'}
          </dt>
          <AllotmentAmountValue text={allotmentText} />
        </div>
        <div>
          <dt className='text-xs font-extrabold tracking-wide text-[#b8761b] uppercase'>
            {lang === 'hi' ? 'आवेदन शुल्क' : 'Application Fee'}
          </dt>
          <dd className='text-lg font-black text-[var(--kdb-primary)]'>{feeText}</dd>
        </div>

        {/* Total Booths / Last Date — only set on the admin-configured
            external-apply categories (e.g. Saras Jyotisar, Mela Ground); a
            normal category has both null and shows neither row. */}
        {category.totalBooths !== null && (
          <div>
            <dt className='text-xs font-extrabold tracking-wide text-[#b8761b] uppercase'>
              {lang === 'hi' ? 'कुल बूथ' : 'Total Booths'}
            </dt>
            <dd className='text-base font-bold text-[#072448]'>{category.totalBooths}</dd>
          </div>
        )}
        {category.lastDate && (
          <div>
            <dt className='text-xs font-extrabold tracking-wide text-[#b8761b] uppercase'>
              {lang === 'hi' ? 'अंतिम तिथि' : 'Last Date'}
            </dt>
            <dd className='text-base font-bold text-[#072448]'>{formatDate(category.lastDate, lang === 'hi' ? 'hi' : 'en')}</dd>
          </div>
        )}
      </dl>

      {/* Description — clamped to 3 lines. A "Read more" link to the category
          detail page (which always shows the full text) appears only when
          the text actually overflows those 3 lines — a fixed character
          count can't predict that, since the same character count wraps to
          2 lines for some categories and 4+ for others depending on word
          lengths and script. */}
      {(category.description || category.descriptionHi) && (
        <CategoryCardDescription
          slug={category.slug}
          text={(lang === 'hi' ? (category.descriptionHi || category.description) : (category.description || category.descriptionHi)) ?? ''}
          readMoreLabel={lang === 'hi' ? 'और पढ़ें' : 'Read more'}
        />
      )}

      {/* Application-closed notice, shown in place of the Apply Now button.
          The card itself stays visible (listOpenCategories no longer
          excludes a closed category) instead of vanishing with no
          explanation. */}
      {category.isApplicationClosed && (
        <p className='mb-2.5 rounded-lg bg-[#fdf2f2] px-3 py-2 text-center text-xs font-bold text-[#b91c1c]'>
          {lang === 'hi' ? 'आवेदन की अवधि समाप्त हो चुकी है।' : 'The application period for this category has closed.'}
        </p>
      )}

      {/* Action Buttons. For an external-apply category (external_apply_url
          set — e.g. Saras Jyotisar, Mela Ground), "Apply Now" bypasses this
          app's own /apply/[slug] form entirely and opens the admin-
          configured external URL (a Google Form) in a new tab; the second
          button becomes "View Details (PDF)" opening the admin-uploaded PDF,
          since there's no in-app category-detail content for these. */}
      <div className='mt-auto grid grid-cols-2 gap-2.5 border-t border-[#f0eae1] pt-4'>
        {category.isApplicationClosed ? (
          <span
            aria-disabled='true'
            className='flex cursor-not-allowed items-center justify-center gap-1.5 rounded-xl bg-[#d9dee3] px-3 py-3 text-center text-sm font-bold text-[#6b7684]'
          >
            {lang === 'hi' ? 'आवेदन बंद' : 'Applications Closed'}
          </span>
        ) : category.externalApplyUrl ? (
          <a
            href={category.externalApplyUrl}
            target='_blank'
            rel='noopener noreferrer'
            className='flex items-center justify-center gap-1.5 rounded-xl bg-[#092b52] px-3 py-3 text-center text-sm font-bold text-white shadow-2xs transition hover:bg-[#061e3a] active:scale-[0.98]'
          >
            <span>{lang === 'hi' ? 'आवेदन करें' : 'Apply Now'}</span>
            <span className='text-sm font-black'>→</span>
          </a>
        ) : (
          <Link
            href={`/apply/${category.slug}`}
            className='flex items-center justify-center gap-1.5 rounded-xl bg-[#092b52] px-3 py-3 text-center text-sm font-bold text-white shadow-2xs transition hover:bg-[#061e3a] active:scale-[0.98]'
          >
            <span>{lang === 'hi' ? 'आवेदन करें' : 'Apply Now'}</span>
            <span className='text-sm font-black'>→</span>
          </Link>
        )}
        {category.pdfPath ? (
          <a
            href={category.pdfPath}
            target='_blank'
            rel='noopener noreferrer'
            className='flex items-center justify-center gap-1.5 rounded-xl border border-[#d6dfe6] bg-white px-3 py-3 text-center text-sm font-bold text-[#092b52] transition hover:border-[#b4c5d5] hover:bg-[#f5f8fb] active:scale-[0.98]'
          >
            <FileTextIcon className='size-4' aria-hidden='true' />
            <span>{lang === 'hi' ? 'विवरण देखें (PDF)' : 'View Details (PDF)'}</span>
          </a>
        ) : (
          <Link
            href={`/categories/${category.slug}`}
            className='flex items-center justify-center rounded-xl border border-[#d6dfe6] bg-white px-3 py-3 text-center text-sm font-bold text-[#092b52] transition hover:border-[#b4c5d5] hover:bg-[#f5f8fb] active:scale-[0.98]'
          >
            <span>{lang === 'hi' ? 'विवरण देखें' : 'View Details'}</span>
          </Link>
        )}
      </div>
    </div>
  )
}

// Measures whether the clamped paragraph actually overflows its 3-line box
// (scrollHeight > clientHeight) and only then renders the "Read more" link.
// Re-checked on resize, since a card's width (and so how many lines the same
// text wraps to) changes across breakpoints.
const CategoryCardDescription = ({ slug, text, readMoreLabel }: { slug: string; text: string; readMoreLabel: string }) => {
  const ref = useRef<HTMLParagraphElement>(null)
  const [isTruncated, setIsTruncated] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current

    if (!el) return

    const check = () => setIsTruncated(el.scrollHeight > el.clientHeight + 1)

    check()

    const observer = new ResizeObserver(check)

    observer.observe(el)

    return () => observer.disconnect()
  }, [text])

  return (
    <div className='mb-5'>
      <p ref={ref} className='line-clamp-3 text-sm leading-relaxed text-[#556980] whitespace-pre-line'>
        {text}
      </p>
      {isTruncated && (
        <Link href={`/categories/${slug}`} className='mt-1 inline-block text-sm font-bold text-[var(--kdb-primary)] hover:underline'>
          {readMoreLabel}
        </Link>
      )}
    </div>
  )
}

/**
 * Renders the "Allotment Amount" value — most categories' text is one short
 * line/figure, shown as plain bold text same as before. A multi-line note
 * authored with "• " bullet lines (e.g. Brand Promotion's "Rs. 1 Lakh and
 * Rs. 1.5 Lakh\n• Small Booth: ...\n• Large Booth: ...\nNote: ...",
 * migration 0065/0066) instead renders as a real bulleted list — reported
 * live: without this, the raw "\n"-joined text ran together on one line
 * ("Rs. 1 Lakh and Rs. 1.5 Lakh • Small Booth: ... • Large Booth: ... Note:
 * ..."), unreadable. Mirrors the same fix already applied to the category
 * detail page's AllotmentAmountNote (src/views/public/category-detail/index.tsx).
 */
const AllotmentAmountValue = ({ text }: { text: string }) => {
  const lines = text.split('\n').filter(line => line.trim() !== '')

  // Accept both "• " and "* " as bullet markers — see the identical fix in
  // category-detail/index.tsx and guidelines/index.tsx.
  const bulletItems = lines.filter(line => /^[•*]/.test(line.trim())).map(line => line.trim().replace(/^[•*]\s*/, ''))

  if (bulletItems.length === 0) {
    if (lines.length > 1) {
      return (
        <dd className='space-y-1 text-sm font-bold text-[#072448]'>
          {lines.map((l, idx) => (
            <p key={idx} className='text-sm font-bold text-[#072448] leading-snug'>{l.trim()}</p>
          ))}
        </dd>
      )
    }

    return <dd className='text-base font-bold text-[#072448] whitespace-pre-line'>{text}</dd>
  }

  const plainLines = lines.filter(line => !/^[•*]/.test(line.trim()))
  const [headline, ...captionLines] = plainLines

  return (
    <dd className='space-y-1.5'>
      {headline && <p className='text-base font-bold text-[#072448]'>{headline}</p>}
      <ul className='space-y-0.5'>
        {bulletItems.map((item, idx) => (
          <li key={idx} className='flex items-baseline gap-1.5 text-sm font-bold text-[#072448]'>
            <span className='text-xs text-[var(--kdb-saffron)]'>●</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
      {captionLines.map((line, idx) => (
        <p key={idx} className='text-xs font-medium text-[#8a95a3]'>
          {line.trim()}
        </p>
      ))}
    </dd>
  )
}

export default CategoryCard
