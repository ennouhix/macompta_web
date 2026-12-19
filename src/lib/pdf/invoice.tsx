import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import type { DocumentDetail } from '@/lib/services/documents';
import type { CompanyDto } from '@/lib/services/companies';
import { formatCents, bpsToPercentInput } from '@/lib/money';
import { formatDisplayDate } from '@/lib/dates';
import { amountToWordsFr, amountToWordsAr } from '@/lib/amount-to-words';
import { ensurePdfFonts, fontFamilyFor } from './fonts';
import { pdfLabels } from './labels';

export interface InvoicePdfProps {
  doc: DocumentDetail;
  company: CompanyDto;
  banks: { label: string; bankName: string | null; rib: string; isDefault: boolean }[];
  locale: string;
}

function money(cents: number): string {
  const s = (Math.abs(cents) / 100).toFixed(2).replace('.', ' ');
  const [intPart, dec] = s.split(' ');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const sign = cents < 0 ? '-' : '';
  return `${sign}${grouped},${dec} MAD`;
}

export function InvoiceDocument({ doc, company, banks, locale }: InvoicePdfProps) {
  ensurePdfFonts();
  const L = pdfLabels(locale);
  const family = fontFamilyFor(locale);
  const rtl = locale === 'ar';
  const isPurchase = doc.type === 'PURCHASE_INVOICE' || doc.type === 'PURCHASE_ORDER';
  const isCredit = doc.type === 'CREDIT_NOTE';
  const docTitle =
    L.pdf[
      (
        {
          QUOTE: 'quote',
          INVOICE: 'invoice',
          CREDIT_NOTE: 'creditNote',
          PURCHASE_ORDER: 'purchaseOrder',
          PURCHASE_INVOICE: 'purchaseInvoice',
        } as const
      )[doc.type]
    ];
  const words =
    locale === 'ar'
      ? amountToWordsAr(doc.totalTtcCents, doc.currency)
      : amountToWordsFr(doc.totalTtcCents, doc.currency);
  const defaultBanks = banks.length
    ? [...banks].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    : [];
  const nonStandardTaxes = [
    ...new Set(doc.lines.filter((l) => l.taxCategory !== 'STANDARD').map((l) => l.taxName)),
  ];

  const styles = StyleSheet.create({
    page: {
      padding: 36,
      fontFamily: family,
      fontSize: 9,
      color: '#111827',
      lineHeight: 1.4,
      textAlign: rtl ? 'right' : 'left',
    },
    row: { flexDirection: rtl ? 'row-reverse' : 'row' },
    between: { flexDirection: rtl ? 'row-reverse' : 'row', justifyContent: 'space-between' },
    headerBlock: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      borderBottomWidth: 2,
      borderBottomColor: '#1e3a8a',
      paddingBottom: 10,
      marginBottom: 12,
    },
    companyName: { fontSize: 15, fontWeight: 'bold', color: '#1e3a8a' },
    docTitle: { fontSize: 17, fontWeight: 'bold', color: '#1e3a8a', textAlign: rtl ? 'left' : 'right' },
    muted: { color: '#4b5563' },
    section: { marginBottom: 10 },
    box: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 3, padding: 8 },
    label: { fontSize: 8, color: '#4b5563' },
    table: { marginTop: 6 },
    th: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      backgroundColor: '#1e3a8a',
      color: '#ffffff',
      paddingVertical: 4,
      paddingHorizontal: 4,
      fontWeight: 'bold',
      fontSize: 8,
    },
    tr: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      borderBottomWidth: 0.5,
      borderBottomColor: '#d1d5db',
      paddingVertical: 4,
      paddingHorizontal: 4,
    },
    cDesc: { flex: 4, textAlign: rtl ? 'right' : 'left' },
    cQty: { flex: 1, textAlign: 'center' },
    cUnit: { flex: 1, textAlign: 'center' },
    cPrice: { flex: 1.4, textAlign: rtl ? 'left' : 'right' },
    cDisc: { flex: 1, textAlign: 'center' },
    cVat: { flex: 1.1, textAlign: 'center' },
    cTotal: { flex: 1.6, textAlign: rtl ? 'left' : 'right' },
    totals: { marginTop: 10, marginStart: 'auto', width: '48%' },
    totalRow: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      paddingVertical: 2,
    },
    grand: {
      borderTopWidth: 1.5,
      borderTopColor: '#1e3a8a',
      marginTop: 3,
      paddingTop: 4,
      fontWeight: 'bold',
      fontSize: 10.5,
    },
    words: {
      marginTop: 8,
      padding: 7,
      backgroundColor: '#eff6ff',
      borderLeftWidth: 3,
      borderLeftColor: '#1e3a8a',
      fontSize: 8.5,
    },
    footer: {
      position: 'absolute',
      bottom: 20,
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
    watermark: {
      position: 'absolute',
      top: 300,
      left: 0,
      right: 0,
      textAlign: 'center',
      fontSize: 70,
      color: '#e5e7eb',
      fontWeight: 'bold',
      transform: 'rotate(-25deg)',
    },
  });

  return (
    <Document title={`${docTitle} ${doc.number ?? L.pdf.draft}`} author={company.name}>
      <Page size="A4" style={styles.page}>
        {doc.status === 'DRAFT' ? (
          <Text style={styles.watermark} fixed>
            {L.pdf.draft}
          </Text>
        ) : null}
        <View style={styles.headerBlock}>
          <View style={{ flex: 1.3 }}>
            <Text style={styles.companyName}>{company.name}</Text>
            <Text style={styles.muted}>
              {company.legalForm}
              {company.capitalCents > 0 ? ` — ${L.pdf.capital} : ${money(company.capitalCents)}` : ''}
            </Text>
            {company.address ? <Text>{company.address}</Text> : null}
            {company.city ? <Text>{company.city}</Text> : null}
            {company.phone || company.email ? (
              <Text>
                {[company.phone ? `${L.pdf.phoneShort} ${company.phone}` : '', company.email ?? '']
                  .filter(Boolean)
                  .join(' — ')}
              </Text>
            ) : null}
            <Text style={{ marginTop: 3 }}>
              {[
                company.ice ? `${L.pdf.ice} : ${company.ice}` : '',
                company.ifNumber ? `${L.pdf.if} : ${company.ifNumber}` : '',
                company.rc ? `${L.pdf.rc} : ${company.rc}` : '',
              ]
                .filter(Boolean)
                .join('  |  ')}
            </Text>
            {company.patente || company.cnss ? (
              <Text>
                {[
                  company.patente ? `${L.pdf.patente} : ${company.patente}` : '',
                  company.cnss ? `${L.pdf.cnss} : ${company.cnss}` : '',
                ]
                  .filter(Boolean)
                  .join('  |  ')}
              </Text>
            ) : null}
          </View>
          <View style={{ flex: 0.9 }}>
            <Text style={styles.docTitle}>{docTitle}</Text>
            <Text style={{ textAlign: rtl ? 'left' : 'right', marginTop: 4, fontWeight: 'bold' }}>
              {L.pdf.number} : {doc.number ?? L.pdf.draft}
            </Text>
            <Text style={{ textAlign: rtl ? 'left' : 'right' }}>
              {L.pdf.date} : {formatDisplayDate(doc.issueDate, locale)}
            </Text>
            {doc.dueDate ? (
              <Text style={{ textAlign: rtl ? 'left' : 'right' }}>
                {L.pdf.dueDate} : {formatDisplayDate(doc.dueDate, locale)}
              </Text>
            ) : null}
            {doc.originalInvoice ? (
              <Text style={{ textAlign: rtl ? 'left' : 'right' }}>
                {L.pdf.originalInvoice} : {doc.originalInvoice.number ?? '—'}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={[styles.row, styles.section]} wrap={false}>
          <View style={[styles.box, { flex: 1 }]}>
            <Text style={styles.label}>{isPurchase ? L.pdf.supplier : L.pdf.billTo}</Text>
            <Text style={{ fontWeight: 'bold', fontSize: 10 }}>{doc.partner.name}</Text>
            {doc.partner.address ? <Text>{doc.partner.address}</Text> : null}
            {doc.partner.city ? <Text>{doc.partner.city}</Text> : null}
            {doc.partner.ice ? (
              <Text>
                {L.pdf.ice} : {doc.partner.ice}
              </Text>
            ) : (
              <Text style={styles.muted}>{L.pdf.ice} : —</Text>
            )}
            {doc.partner.ifNumber ? (
              <Text>
                {L.pdf.if} : {doc.partner.ifNumber}
              </Text>
            ) : null}
            {doc.partner.rc ? (
              <Text>
                {L.pdf.rc} : {doc.partner.rc}
              </Text>
            ) : null}
            {doc.partner.phone ? (
              <Text>
                {L.pdf.phoneShort} {doc.partner.phone}
              </Text>
            ) : null}
          </View>
          <View style={{ width: 12 }} />
          <View style={[styles.box, { flex: 1 }]}>
            <Text style={styles.label}>{L.pdf.paymentTerms}</Text>
            <Text>
              {doc.paymentTerms || (company.paymentTermsDays > 0 ? `${company.paymentTermsDays} j` : '—')}
            </Text>
            {doc.latePenaltyNote ? (
              <>
                <Text style={[styles.label, { marginTop: 5 }]}>{L.pdf.latePenalty}</Text>
                <Text>{doc.latePenaltyNote}</Text>
              </>
            ) : null}
          </View>
        </View>

        <View style={styles.table}>
          <View style={styles.th} fixed>
            <Text style={styles.cDesc}>{L.pdf.description}</Text>
            <Text style={styles.cQty}>{L.pdf.quantity}</Text>
            <Text style={styles.cUnit}>{L.pdf.unit}</Text>
            <Text style={styles.cPrice}>{L.pdf.unitPrice}</Text>
            <Text style={styles.cDisc}>{L.pdf.discount}</Text>
            <Text style={styles.cVat}>{L.pdf.vatRate}</Text>
            <Text style={styles.cTotal}>{L.pdf.lineTotal}</Text>
          </View>
          {doc.lines.map((l) => (
            <View key={l.id} style={styles.tr} wrap={false}>
              <Text style={styles.cDesc}>{l.description}</Text>
              <Text style={styles.cQty}>{l.quantity}</Text>
              <Text style={styles.cUnit}>{l.unit}</Text>
              <Text style={styles.cPrice}>{money(l.priceHtCents)}</Text>
              <Text style={styles.cDisc}>
                {l.discountBps > 0 ? `${bpsToPercentInput(l.discountBps)} %` : '—'}
              </Text>
              <Text style={styles.cVat}>
                {l.taxCategory === 'STANDARD' ? `${bpsToPercentInput(l.taxRateBps)} %` : l.taxName}
              </Text>
              <Text style={styles.cTotal}>{money(l.lineSubtotalCents)}</Text>
            </View>
          ))}
        </View>

        {nonStandardTaxes.length > 0 ? (
          <Text style={{ marginTop: 6, fontSize: 8, fontStyle: 'italic' }}>
            {L.pdf.exemptMention} : {nonStandardTaxes.join(' — ')}
          </Text>
        ) : null}

        <View style={styles.totals} wrap={false}>
          <View style={styles.totalRow}>
            <Text>{L.pdf.subtotalHt}</Text>
            <Text>{money(doc.totalHtCents)}</Text>
          </View>
          {doc.discountCents > 0 ? (
            <View style={styles.totalRow}>
              <Text>{L.pdf.discount}</Text>
              <Text>-{money(doc.discountCents)}</Text>
            </View>
          ) : null}
          <View style={styles.totalRow}>
            <Text>{L.pdf.totalVat}</Text>
            <Text>{money(doc.totalVatCents)}</Text>
          </View>
          <View style={[styles.totalRow, styles.grand]}>
            <Text>{L.pdf.totalTtc}</Text>
            <Text>{money(doc.totalTtcCents)}</Text>
          </View>
          {doc.withholdingCents > 0 ? (
            <>
              <View style={styles.totalRow}>
                <Text>{L.pdf.withholding}</Text>
                <Text>-{money(doc.withholdingCents)}</Text>
              </View>
              <View style={[styles.totalRow, styles.grand]}>
                <Text>{L.pdf.netPayable}</Text>
                <Text>{money(doc.netPayableCents)}</Text>
              </View>
            </>
          ) : null}
        </View>

        {doc.vatSummary.length > 0 && doc.vatSummary.some((v) => v.taxCents > 0 || v.baseHtCents > 0) ? (
          <View style={{ marginTop: 10, width: '55%' }} wrap={false}>
            <Text style={{ fontWeight: 'bold', fontSize: 8.5, marginBottom: 2 }}>{L.pdf.vatBreakdown}</Text>
            <View style={styles.th}>
              <Text style={{ flex: 2 }}>{L.pdf.rate}</Text>
              <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.baseHt}</Text>
              <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{L.pdf.vatAmount}</Text>
            </View>
            {doc.vatSummary.map((v) => (
              <View key={`${v.taxName}-${v.taxRateBps}`} style={styles.tr}>
                <Text style={{ flex: 2 }}>{v.taxName}</Text>
                <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(v.baseHtCents)}</Text>
                <Text style={{ flex: 2, textAlign: rtl ? 'left' : 'right' }}>{money(v.taxCents)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.words} wrap={false}>
          <Text style={{ fontWeight: 'bold', fontSize: 8 }}>{L.pdf.amountInWords}</Text>
          <Text style={{ marginTop: 1 }}>{words}</Text>
        </View>

        {isCredit && doc.originalInvoice ? (
          <Text style={{ marginTop: 6, fontSize: 8 }}>
            {L.pdf.originalInvoice} : {doc.originalInvoice.number ?? '—'}
          </Text>
        ) : null}

        {defaultBanks.length > 0 ? (
          <View style={{ marginTop: 10 }} wrap={false}>
            <Text style={{ fontWeight: 'bold', fontSize: 8.5 }}>{L.pdf.bankInfo}</Text>
            {defaultBanks.map((b, i) => (
              <Text key={i} style={{ fontSize: 8.5 }}>
                {[b.label, b.bankName].filter(Boolean).join(' — ')} : {L.pdf.rib}{' '}
                {b.rib.replace(/(\d{4})(?=\d)/g, '$1 ')}
                {i === 0 && b.isDefault ? ' *' : ''}
              </Text>
            ))}
          </View>
        ) : null}

        {doc.notes ? (
          <View style={{ marginTop: 8 }}>
            <Text style={{ fontWeight: 'bold', fontSize: 8.5 }}>{L.common.notes}</Text>
            <Text style={{ fontSize: 8.5 }}>{doc.notes}</Text>
          </View>
        ) : null}

        {company.legalMentions || company.invoiceFooterNote ? (
          <View style={{ marginTop: 8 }}>
            {company.legalMentions ? (
              <>
                <Text style={{ fontWeight: 'bold', fontSize: 8 }}>{L.pdf.legalMentions}</Text>
                <Text style={{ fontSize: 8 }}>{company.legalMentions}</Text>
              </>
            ) : null}
            {company.invoiceFooterNote ? (
              <Text style={{ fontSize: 8, marginTop: 2 }}>{company.invoiceFooterNote}</Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.footer} fixed>
          <Text>{L.pdf.generatedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `${L.pdf.page} ${pageNumber} / ${totalPages}`} />
        </Text>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(props: InvoicePdfProps): Promise<Buffer> {
  ensurePdfFonts();
  return renderToBuffer(<InvoiceDocument {...props} />);
}

export { formatCents };
