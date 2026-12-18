'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { switchCompanyAction } from '@/app/actions/auth';

export interface CompanyOption {
  companyId: string;
  companyName: string;
}

export function CompanySwitcher({ companies, currentId }: { companies: CompanyOption[]; currentId: string }) {
  const t = useTranslations('common');
  const [pending, setPending] = useState(false);
  if (companies.length <= 1) {
    return <span className="hidden text-sm font-medium sm:inline">{companies[0]?.companyName ?? ''}</span>;
  }
  return (
    <label className="flex min-w-0 items-center gap-1">
      <span className="sr-only">{t('switchCompany')}</span>
      <select
        className="select h-8 max-w-[180px] text-xs"
        value={currentId}
        disabled={pending}
        onChange={async (e) => {
          const id = e.target.value;
          setPending(true);
          try {
            await switchCompanyAction(id);
            window.location.assign('/dashboard');
          } catch {
            // ignore
          } finally {
            setPending(false);
          }
        }}
      >
        {companies.map((c) => (
          <option key={c.companyId} value={c.companyId}>
            {c.companyName}
          </option>
        ))}
      </select>
    </label>
  );
}
