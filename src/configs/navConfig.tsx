// Third-party Imports
import type * as Icon from 'lucide-react'

type IconName = keyof typeof Icon

export type MenuLeafSubItem = {
  label: string
  href: string
  activePath?: string
  badge?: string
  badgeClassName?: string
  target?: '_blank' | '_self' | '_parent' | '_top'

  /** Permission required to see this item. Enforced server-side too — see src/lib/rbac. */
  permission?: string
}

export type MenuGroupSubItem = {
  label: string
  childItems: MenuLeafSubItem[]
}

export type MenuSubItem = MenuLeafSubItem | MenuGroupSubItem

export type MenuItem = {
  icon: IconName
  label: string
  permission?: string
} & (
  | {
      href: string
      badge?: string
      badgeClassName?: string
      childItems?: never
      target?: '_blank' | '_self' | '_parent' | '_top'
    }
  | {
      href?: never
      badge?: string
      badgeClassName?: string
      childItems: MenuSubItem[]
    }
)

export type NavItem = {
  groupLabel?: string
  items: MenuItem[]
}

/**
 * KDB Admin Panel navigation. Structure/grouping per .ai/ADMIN_PANEL.md and
 * .ai/ADMIN_TRANSFORMATION_PLAN.md Section 5. `permission` keys correspond to
 * .ai/RBAC.md's permission catalogue and are enforced again server-side —
 * this file only controls what's rendered, never what's authorized.
 */
export const navItems: NavItem[] = [
  {
    groupLabel: 'Overview',
    items: [
      {
        icon: 'LayoutDashboard',
        label: 'Dashboard',
        href: '/admin/dashboard',
        permission: 'dashboard:view'
      }
    ]
  },
  {
    groupLabel: 'Applications',
    items: [
      {
        icon: 'FileText',
        label: 'All Applications',
        href: '/admin/applications',
        permission: 'application:view'
      },
      {
        icon: 'Building2',
        label: 'Mela Ground Applications',
        href: '/admin/mela-ground-applications',
        permission: 'application:view'
      },
      {
        icon: 'Building2',
        label: 'Jyotisar SARAS Applications',
        href: '/admin/jyotisar-saras-applications',
        permission: 'application:view'
      }
    ]
  },
  {
    groupLabel: 'Verification',
    items: [
      {
        icon: 'ShieldCheck',
        label: 'Allotted Applications',
        href: '/police/dashboard',
        permission: 'police:view'
      }
    ]
  },
  {
    groupLabel: 'Payments',
    items: [
      {
        icon: 'CreditCard',
        label: 'All Payments',
        href: '/admin/payments',
        permission: 'payment:view'
      }
    ]
  },
  {
    groupLabel: 'Inventory & Allotment',
    items: [
      {
        icon: 'Store',
        label: 'Inventory / Booths/Stalls',
        href: '/admin/inventory',
        permission: 'inventory:view'
      },
      {
        icon: 'Map',
        label: 'Booth/Stall Locations',
        href: '/admin/settings/maps',
        permission: 'config:manage'
      },
      {
        icon: 'Shuffle',
        label: 'Draw Process',
        href: '/admin/draw',
        permission: 'draw:view'
      },
      {
        icon: 'ClipboardCheck',
        label: 'Booth/Stall Allotment',
        href: '/admin/allotment',
        permission: 'allotment:perform'
      },
      {
        icon: 'Megaphone',
        label: 'Declare Result',
        href: '/admin/declare-result',
        permission: 'allotment:perform'
      },
      {
        icon: 'FileCheck2',
        label: 'Results',
        href: '/admin/results',
        permission: 'config:manage'
      }
    ]
  },
  {
    groupLabel: 'Reports & Security',
    items: [
      {
        icon: 'BarChart3',
        label: 'Reports & Exports',
        href: '/admin/reports',
        permission: 'report:view'
      },
      {
        icon: 'ShieldAlert',
        label: 'Audit Logs',
        href: '/admin/audit-logs',
        permission: 'audit:view'
      },
      {
        icon: 'BellRing',
        label: 'Notification Logs',
        href: '/admin/notification-logs',
        permission: 'audit:view'
      }
    ]
  },
  {
    groupLabel: 'Administration',
    items: [
      {
        icon: 'Settings',
        label: 'Settings',
        permission: 'config:manage',
        childItems: [
          { label: 'Razorpay', href: '/admin/settings/razorpay' },
          { label: 'WhatsApp / SMS', href: '/admin/settings/notifications' },
          { label: 'Fees / Categories / Event', href: '/admin/settings/general' },
          { label: 'Homepage Notices', href: '/admin/settings/notices' },
          { label: 'Corrigendum Popup', href: '/admin/settings/corrigendum' },
          { label: 'Apply-Anyway Links', href: '/admin/settings/apply-links' },
          { label: 'Auction Payment', href: '/admin/settings/auction-payment' },
          { label: 'Release Allotment Letters', href: '/admin/settings/allotment-letters' },
          { label: 'Notification Board', href: '/admin/settings/notification-board' },
          { label: 'Offline Payments', href: '/admin/settings/offline-payments' },
          { label: 'reCAPTCHA', href: '/admin/settings/recaptcha' },
          { label: 'Contact & Social', href: '/admin/settings/contact' },
          { label: 'Coming Soon Mode', href: '/admin/settings/coming-soon' }
        ]
      }
    ]
  }
]
