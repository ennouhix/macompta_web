import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { ensurePdfFonts, fontFamilyFor } from './fonts';
import { pdfLabels } from './labels';
import type { VatReportSnapshot } from '@/lib/services/vat';
import type { AgedReceivables, SalesPurchasesJournal } from '@/lib/services/vat';
import { formatDisplayDate } from '@/lib/dates';

function money(cents: number): string {
  const s = (Math.abs(cents) / 100).toFixed(2).replace('.', ' ');
  const [intPart, dec] = s.split(' ');
  return `${cents < 0 ? '-' : ''}${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec} MAD`;
}

function baseStyles(locale: string) {
  const rtl = locale === 'ar';
  return StyleSheet.create({
    page: {
      padding: 36,
      fontFamily: fontFamilyFor(locale),
      fontSize: 8.5,
      color: '#111827',
      textAlign: rtl ? 'right' : 'left',
    },
    row: { flexDirection: rtl ? 'row-reverse' : 'row' },
    between: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-end',
    },
    title: { fontSize: 15, fontWeight: 'bold', color: '#1e3a8a' },
    subtitle: { color: '#4b5563', marginTop: 2 },
    headerLine: { borderBottomWidth: 2, borderBottomColor: '#1e3a8a', paddingBottom: 8, marginBottom: 12 },
    th: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      backgroundColor: '#1e3a8a',
      color: '#fff',
      paddingVertical: 4,
      paddingHorizontal: 4,
      fontWeight: 'bold',
      fontSize: 7.5,
    },
    tr: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      borderBottomWidth: 0.5,
      borderBottomColor: '#d1d5db',
      paddingVertical: 3.5,
      paddingHorizontal: 4,
    },
    totalRow: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      fontWeight: 'bold',
      borderTopWidth: 1.5,
      borderTopColor: '#1e3a8a',
      paddingVertical: 4,
      paddingHorizontal: 4,
      marginTop: 2,
    },
    right: { textAlign: rtl ? 'left' : 'right' },
    center: { textAlign: 'center' },
    muted: { color: '#4b5563' },
    h2: { fontWeight: 'bold', fontSize: 10, marginTop: 12, marginBottom: 4, color: '#1e3a8a' },
    footer: {
      position: 'absolute',
      bottom: 22,
      left: 36,
      right: 36,
      borderTopWidth: 0.5,
      borderTopColor: '#d1d5db',
      paddingTop: 4,
      fontSize: 7,
      color: '#6b7280',
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
    },
  });
}

// ---------------------------------------------------------------------------
// Rapport de TVA
// ---------------------------------------------------------------------------

export interface VatReportPdfProps {
  snapshot: VatReportSnapshot;
  locale: string;
}

export function VatReportDocument({ snapshot, locale }: VatReportPdfProps) {
  ensurePdfFonts();
  const L = pdfLabels(locale);
  const rtl = locale === 'ar';
  const s = baseStyles(locale);
  const t = snapshot.totals;
  const lineBlock = (
    title: string,
    lines: VatReportSnapshot['invoiced'],
    totalBase: number,
    totalTax: number,
  ) => (
    <View>
      <Text style={s.h2}>{title}</Text>
      {lines.length === 0 ? (
        <Text style={s.muted}>—</Text>
      ) : (
        <>
          <View style={s.th}>
            <Text style={{ flex: 3 }}>{L.pdf.rate}</Text>
            <Text style={{ flex: 1.5 }}>{L.common.tax}</Text>
            <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.baseHt}</Text>
            <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.vatAmount}</Text>
          </View>
          {lines.map((l, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <Text style={{ flex: 3 }}>{l.taxName}</Text>
              <Text style={{ flex: 1.5 }}>{l.rubriqueCode || '—'}</Text>
              <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(l.baseHtCents)}</Text>
              <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(l.taxCents)}</Text>
            </View>
          ))}
          <View style={s.totalRow}>
            <Text style={{ flex: 4.5 }}>{L.pdf.total}</Text>
            <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(totalBase)}</Text>
            <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(totalTax)}</Text>
          </View>
        </>
      )}
    </View>
  );

  return (
    <Document title={`${L.pdf.reportTitle} — ${snapshot.periodLabel}`}>
      <Page size="A4" style={s.page}>
        <View style={s.headerLine}>
          <View style={s.between}>
            <View>
              <Text style={{ fontWeight: 'bold', fontSize: 13, color: '#1e3a8a' }}>
                {snapshot.companyName}
              </Text>
              <Text style={s.muted}>{L.pdf.reportTitle}</Text>
            </View>
            <View>
              <Text style={{ fontWeight: 'bold', textAlign: rtl ? 'left' : 'right' }}>
                {snapshot.periodLabel}
              </Text>
              <Text style={[s.muted, { textAlign: rtl ? 'left' : 'right' }]}>
                {L.pdf.regime} : {L.enums.vatRegime[snapshot.regime]}
              </Text>
              <Text style={[s.muted, { textAlign: rtl ? 'left' : 'right' }]}>
                {snapshot.periodStart} → {snapshot.periodEnd}
              </Text>
            </View>
          </View>
        </View>

        {lineBlock(L.pdf.invoiced, snapshot.invoiced, t.invoicedBaseCents, t.invoicedTaxCents)}
        {lineBlock(
          L.pdf.deductibleAssets,
          snapshot.deductibleAssets,
          t.deductibleAssetsBaseCents,
          t.deductibleAssetsTaxCents,
        )}
        {lineBlock(
          L.pdf.deductibleCharges,
          snapshot.deductibleCharges,
          t.deductibleChargesBaseCents,
          t.deductibleChargesTaxCents,
        )}

        <Text style={s.h2}>{L.vat.totals}</Text>
        <View style={s.tr}>
          <Text style={{ flex: 4 }}>{L.vat.deductible}</Text>
          <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(t.deductibleTaxCents)}</Text>
        </View>
        {t.vatDueCents > 0 ? (
          <View style={s.totalRow}>
            <Text style={{ flex: 4 }}>{L.pdf.vatDue}</Text>
            <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(t.vatDueCents)}</Text>
          </View>
        ) : (
          <View style={s.totalRow}>
            <Text style={{ flex: 4 }}>{L.pdf.vatCredit}</Text>
            <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(t.vatCreditCents)}</Text>
          </View>
        )}

        {snapshot.details.length > 0 ? (
          <>
            <Text style={s.h2}>{L.vat.detail}</Text>
            <View style={s.th}>
              <Text style={{ flex: 1.3 }}>{L.vat.date}</Text>
              <Text style={{ flex: 2.2 }}>{L.vat.partner}</Text>
              <Text style={{ flex: 2 }}>{L.vat.document}</Text>
              <Text style={{ flex: 2 }}>{L.vat.rubrique}</Text>
              <Text style={{ flex: 1.7, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.baseHt}</Text>
              <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.vatAmount}</Text>
            </View>
            {snapshot.details.map((d, i) => (
              <View key={i} style={s.tr} wrap={false}>
                <Text style={{ flex: 1.3 }}>{d.date}</Text>
                <Text style={{ flex: 2.2 }}>{d.partnerName}</Text>
                <Text style={{ flex: 2 }}>{d.documentNumber ?? d.label}</Text>
                <Text style={{ flex: 2 }}>{d.rubriqueCode || d.taxName}</Text>
                <Text style={{ flex: 1.7, textAlign: rtl ? 'left' : 'right' }}>{money(d.baseHtCents)}</Text>
                <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{money(d.taxCents)}</Text>
              </View>
            ))}
          </>
        ) : null}

        <Text style={[s.muted, { marginTop: 12, fontSize: 7.5 }]}>{L.pdf.internalReportNote}</Text>
        <Text style={s.footer} fixed>
          <Text>{L.pdf.generatedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `${L.pdf.page} ${pageNumber} / ${totalPages}`} />
        </Text>
      </Page>
    </Document>
  );
}

export async function renderVatReportPdf(snapshot: VatReportSnapshot, locale: string): Promise<Buffer> {
  ensurePdfFonts();
  return renderToBuffer(<VatReportDocument snapshot={snapshot} locale={locale} />);
}

// ---------------------------------------------------------------------------
// Balance âgée
// ---------------------------------------------------------------------------

export interface AgedPdfProps {
  aged: AgedReceivables;
  companyName: string;
  locale: string;
}

export function AgedDocument({ aged, companyName, locale }: AgedPdfProps) {
  ensurePdfFonts();
  const L = pdfLabels(locale);
  const rtl = locale === 'ar';
  const s = baseStyles(locale);
  return (
    <Document title={`${L.pdf.agedTitle} ${aged.asOf}`}>
      <Page size="A4" style={s.page} orientation="landscape">
        <View style={s.headerLine}>
          <View style={s.between}>
            <View>
              <Text style={{ fontWeight: 'bold', fontSize: 13, color: '#1e3a8a' }}>{companyName}</Text>
              <Text style={s.title}>{L.pdf.agedTitle}</Text>
            </View>
            <Text style={{ fontWeight: 'bold' }}>
              {L.pdf.asOf} {formatDisplayDate(new Date(`${aged.asOf}T12:00:00.000Z`), locale)}
            </Text>
          </View>
        </View>
        <View style={s.th}>
          <Text style={{ flex: 3 }}>{L.common.partner}</Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.current}</Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.d1_30}</Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.d31_60}</Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.d61_90}</Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.over90}</Text>
          <Text style={{ flex: 1.8, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.total}</Text>
        </View>
        {aged.rows.map((r) => (
          <View key={r.partnerId} style={s.tr} wrap={false}>
            <Text style={{ flex: 3 }}>{r.partnerName}</Text>
            <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{money(r.currentCents)}</Text>
            <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{money(r.days1to30Cents)}</Text>
            <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{money(r.days31to60Cents)}</Text>
            <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{money(r.days61to90Cents)}</Text>
            <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>{money(r.over90Cents)}</Text>
            <Text style={{ flex: 1.8, textAlign: rtl ? 'left' : 'right' }}>{money(r.totalCents)}</Text>
          </View>
        ))}
        <View style={s.totalRow}>
          <Text style={{ flex: 3 }}>{L.pdf.total}</Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>
            {money(aged.totals.currentCents)}
          </Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>
            {money(aged.totals.days1to30Cents)}
          </Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>
            {money(aged.totals.days31to60Cents)}
          </Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>
            {money(aged.totals.days61to90Cents)}
          </Text>
          <Text style={{ flex: 1.5, textAlign: rtl ? 'left' : 'right' }}>
            {money(aged.totals.over90Cents)}
          </Text>
          <Text style={{ flex: 1.8, textAlign: rtl ? 'left' : 'right' }}>
            {money(aged.totals.totalCents)}
          </Text>
        </View>
        <Text style={[s.muted, { marginTop: 12, fontSize: 7.5 }]}>{L.pdf.internalReportNote}</Text>
        <Text style={s.footer} fixed>
          <Text>{L.pdf.generatedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `${L.pdf.page} ${pageNumber} / ${totalPages}`} />
        </Text>
      </Page>
    </Document>
  );
}

export async function renderAgedPdf(props: AgedPdfProps): Promise<Buffer> {
  ensurePdfFonts();
  return renderToBuffer(<AgedDocument {...props} />);
}

// ---------------------------------------------------------------------------
// Journaux ventes / achats
// ---------------------------------------------------------------------------

export interface JournalPdfProps {
  journal: SalesPurchasesJournal;
  title: string;
  companyName: string;
  locale: string;
}

export function JournalDocument({ journal, title, companyName, locale }: JournalPdfProps) {
  ensurePdfFonts();
  const L = pdfLabels(locale);
  const rtl = locale === 'ar';
  const s = baseStyles(locale);
  return (
    <Document title={`${title} ${journal.from} — ${journal.to}`}>
      <Page size="A4" style={s.page} orientation="landscape">
        <View style={s.headerLine}>
          <View style={s.between}>
            <View>
              <Text style={{ fontWeight: 'bold', fontSize: 13, color: '#1e3a8a' }}>{companyName}</Text>
              <Text style={s.title}>{title}</Text>
            </View>
            <Text style={{ fontWeight: 'bold' }}>
              {formatDisplayDate(new Date(`${journal.from}T12:00:00.000Z`), locale)} →{' '}
              {formatDisplayDate(new Date(`${journal.to}T12:00:00.000Z`), locale)}
            </Text>
          </View>
        </View>
        <View style={s.th}>
          <Text style={{ flex: 1.4 }}>{L.pdf.date}</Text>
          <Text style={{ flex: 1.6 }}>{L.common.reference}</Text>
          <Text style={{ flex: 1.6 }}>{L.common.type}</Text>
          <Text style={{ flex: 3 }}>{L.common.partner}</Text>
          <Text style={{ flex: 1.7 }}>{L.pdf.ice}</Text>
          <Text style={{ flex: 1.6, textAlign: rtl ? 'left' : 'right' }}>{L.common.ht}</Text>
          <Text style={{ flex: 1.4, textAlign: rtl ? 'left' : 'right' }}>{L.common.vat}</Text>
          <Text style={{ flex: 1.7, textAlign: rtl ? 'left' : 'right' }}>{L.common.ttc}</Text>
        </View>
        {journal.rows.map((r) => (
          <View key={r.id} style={s.tr} wrap={false}>
            <Text style={{ flex: 1.4 }}>
              {formatDisplayDate(new Date(`${r.date}T12:00:00.000Z`), locale)}
            </Text>
            <Text style={{ flex: 1.6 }}>{r.number ?? '—'}</Text>
            <Text style={{ flex: 1.6 }}>
              {
                L.pdf[
                  r.type === 'CREDIT_NOTE'
                    ? 'creditNoteShort'
                    : r.type === 'PURCHASE_INVOICE'
                      ? 'invoiceShort'
                      : 'invoiceShort'
                ]
              }
            </Text>
            <Text style={{ flex: 3 }}>{r.partnerName}</Text>
            <Text style={{ flex: 1.7 }}>{r.partnerIce ?? '—'}</Text>
            <Text style={{ flex: 1.6, textAlign: rtl ? 'left' : 'right' }}>
              {money(r.totalHtCents * r.sign)}
            </Text>
            <Text style={{ flex: 1.4, textAlign: rtl ? 'left' : 'right' }}>
              {money(r.totalVatCents * r.sign)}
            </Text>
            <Text style={{ flex: 1.7, textAlign: rtl ? 'left' : 'right' }}>
              {money(r.totalTtcCents * r.sign)}
            </Text>
          </View>
        ))}
        <View style={s.totalRow}>
          <Text style={{ flex: 8.3 }}>{L.common.total}</Text>
          <Text style={{ flex: 1.6, textAlign: rtl ? 'left' : 'right' }}>
            {money(journal.totals.totalHtCents)}
          </Text>
          <Text style={{ flex: 1.4, textAlign: rtl ? 'left' : 'right' }}>
            {money(journal.totals.totalVatCents)}
          </Text>
          <Text style={{ flex: 1.7, textAlign: rtl ? 'left' : 'right' }}>
            {money(journal.totals.totalTtcCents)}
          </Text>
        </View>
        <Text style={[s.muted, { marginTop: 12, fontSize: 7.5 }]}>{L.pdf.internalReportNote}</Text>
        <Text style={s.footer} fixed>
          <Text>{L.pdf.generatedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `${L.pdf.page} ${pageNumber} / ${totalPages}`} />
        </Text>
      </Page>
    </Document>
  );
}

export async function renderJournalPdf(props: JournalPdfProps): Promise<Buffer> {
  ensurePdfFonts();
  return renderToBuffer(<JournalDocument {...props} />);
}
