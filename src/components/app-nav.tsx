'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { Link } from '@/i18n/navigation';
import {
  LayoutDashboard,
  Users,
  Package,
  FileText,
  CreditCard,
  Landmark,
  Receipt,
  Clock,
  BookOpen,
  ShoppingCart,
  Calculator,
  Send,
  Settings,
  ShieldCheck,
  Building2,
  type LucideIcon,
} from 'lucide-react';

interface NavItem {
  href: string;
  key: string;
  icon: LucideIcon;
}

const GROUPS: { titleKey: string; items: NavItem[] }[] = [
  {
    titleKey: 'nav.dashboard',
    items: [
      { href: '/dashboard', key: 'nav.dashboard', icon: LayoutDashboard },
      { href: '/documents', key: 'nav.documents', icon: FileText },
      { href: '/payments', key: 'nav.payments', icon: CreditCard },
      { href: '/instruments', key: 'nav.instruments', icon: Landmark },
      { href: '/partners', key: 'nav.partners', icon: Users },
      { href: '/products', key: 'nav.products', icon: Package },
    ],
  },
  {
    titleKey: 'nav.vat',
    items: [
      { href: '/vat', key: 'nav.vat', icon: Receipt },
      { href: '/aged', key: 'nav.aged', icon: Clock },
      { href: '/sales-journal', key: 'nav.salesJournal', icon: BookOpen },
      { href: '/purchase-journal', key: 'nav.purchaseJournal', icon: ShoppingCart },
      { href: '/accounting', key: 'nav.accounting', icon: Calculator },
      { href: '/einvoice', key: 'nav.einvoice', icon: Send },
    ],
  },
  {
    titleKey: 'nav.settings',
    items: [
      { href: '/settings', key: 'nav.settings', icon: Settings },
      { href: '/audit', key: 'nav.audit', icon: ShieldCheck },
      { href: '/companies', key: 'nav.companies', icon: Building2 },
    ],
  },
];

export function AppNav({ className }: { className?: string }) {
  const t = useTranslations();
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return (
    <nav className={className} aria-label={t('common.menu')}>
      {GROUPS.map((group, idx) => (
        <div key={idx} className="space-y-1">
          <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t(group.titleKey as never)}
          </p>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors ${
                  active ? 'bg-primary text-primary-foreground shadow-sm' : 'hover:bg-muted'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span>{t(item.key as never)}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Version compacte horizontale pour mobile. */
export function AppNavMobile() {
  const t = useTranslations();
  const pathname = usePathname();
  const items = GROUPS.flatMap((g) => g.items).slice(0, 9);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return (
    <nav
      className="flex gap-1 overflow-x-auto border-b bg-card px-2 py-1.5 lg:hidden"
      aria-label={t('common.menu')}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={false}
            className={`flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${
              active ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {t(item.key as never)}
          </Link>
        );
      })}
    </nav>
  );
}
