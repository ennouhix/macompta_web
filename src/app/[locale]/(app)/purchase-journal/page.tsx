import { JournalView } from '@/components/journal-view';
import type { SearchParams } from '@/lib/search-params';

export const dynamic = 'force-dynamic';

export default async function PurchaseJournalPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  const qs = await searchParams;
  return <JournalView kind="purchases" locale={locale} qs={qs} />;
}
