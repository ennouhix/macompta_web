'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { importPartnersAction } from '@/app/actions/partners';

export function PartnerImportForm({ onDone }: { onDone?: () => void }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [csv, setCsv] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    created: number;
    skipped: number;
    errors: { line: number; message: string }[];
    duplicateWarnings: string[];
  } | null>(null);

  function errText(key: string): string {
    try {
      return t(key as never);
    } catch {
      return key;
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result ?? ''));
    reader.readAsText(file);
  }

  async function submit() {
    setError(null);
    setResult(null);
    setPending(true);
    try {
      const res = await importPartnersAction(csv);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setResult(res.data);
      router.refresh();
      onDone?.();
    } catch {
      setError('errors.unexpected');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="partner-import">
      {error ? (
        <div className="alert-error" role="alert">
          {errText(error)}
        </div>
      ) : null}
      {result ? (
        <div className="space-y-2" data-testid="import-result">
          <div className="alert-success">
            {t('partners.importResult', { created: result.created, skipped: result.skipped })}
          </div>
          {result.errors.length > 0 ? (
            <div className="alert-warning text-xs">
              <p className="font-semibold">{t('partners.importErrors')}</p>
              <ul className="mt-1 list-inside list-disc">
                {result.errors.slice(0, 20).map((e, i) => (
                  <li key={i}>
                    Ligne {e.line} : {errText(e.message)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.duplicateWarnings.length > 0 ? (
            <div className="alert-warning text-xs">
              <p className="font-semibold">{t('partners.duplicateWarnings')}</p>
              <ul className="mt-1 list-inside list-disc">
                {result.duplicateWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
      <div>
        <label className="label" htmlFor="import-file">
          {t('partners.chooseFile')}
        </label>
        <input id="import-file" type="file" accept=".csv,text/csv" className="input" onChange={onFile} />
      </div>
      <div>
        <label className="label" htmlFor="import-text">
          {t('partners.importPlaceholder')}
        </label>
        <textarea
          id="import-text"
          className="textarea font-mono text-xs"
          rows={7}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          data-testid="import-csv-text"
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('partners.csvHelp')}</p>
      <div className="flex justify-end">
        <button
          type="button"
          className="btn-primary btn-md"
          onClick={submit}
          disabled={pending || !csv.trim()}
          data-testid="import-submit"
        >
          {pending ? t('common.loading') : t('partners.importSubmit')}
        </button>
      </div>
    </div>
  );
}
