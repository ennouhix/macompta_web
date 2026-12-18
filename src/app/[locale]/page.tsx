import { redirect } from '@/i18n/navigation';
import { getSessionUser } from '@/lib/authz';

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await getSessionUser();
  redirect({ href: user ? '/dashboard' : '/login', locale });
}
