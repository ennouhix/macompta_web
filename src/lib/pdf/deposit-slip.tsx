import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { ensurePdfFonts, fontFamilyFor } from './fonts';
import { pdfLabels } from './labels';
import { formatDisplayDate } from '@/lib/dates';

export interface DepositSlipInstrument {
  type: 'CHEQUE' | 'EFFET';
  number: string;
  bankName: string | null;
  drawer: string;
  dueDate: Date;
  amountCents: number;
}

export interface DepositSlipProps {
  company: {
    name: string;
    ice: string | null;
    ifNumber: string | null;
    address: string | null;
    city: string | null;
  };
  bank: { label: string; bankName: string | null; rib: string } | null;
  instruments: DepositSlipInstrument[];
  depositDate: Date;
  locale: string;
}

function money(cents: number): string {
  const s = (Math.abs(cents) / 100).toFixed(2).replace('.', ' ');
  const [intPart, dec] = s.split(' ');
  return `${cents < 0 ? '-' : ''}${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec} MAD`;
}

export function DepositSlipDocument({ company, bank, instruments, depositDate, locale }: DepositSlipProps) {
  ensurePdfFonts();
  const L = pdfLabels(locale);
  const family = fontFamilyFor(locale);
  const rtl = locale === 'ar';
  const total = instruments.reduce((a, i) => a + i.amountCents, 0);
  const styles = StyleSheet.create({
    page: {
      padding: 36,
      fontFamily: family,
      fontSize: 9,
      color: '#111827',
      textAlign: rtl ? 'right' : 'left',
    },
    row: { flexDirection: rtl ? 'row-reverse' : 'row' },
    between: { flexDirection: rtl ? 'row-reverse' : 'row', justifyContent: 'space-between' },
    title: { fontSize: 16, fontWeight: 'bold', color: '#1e3a8a' },
    muted: { color: '#4b5563' },
    box: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 3, padding: 8, marginBottom: 10 },
    th: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      backgroundColor: '#1e3a8a',
      color: '#fff',
      padding: 4,
      fontWeight: 'bold',
      fontSize: 8,
    },
    tr: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      borderBottomWidth: 0.5,
      borderBottomColor: '#d1d5db',
      padding: 4,
    },
    cType: { flex: 1.2 },
    cNum: { flex: 1.3 },
    cDrawer: { flex: 2.2 },
    cBank: { flex: 1.5 },
    cDue: { flex: 1.1, textAlign: 'center' },
    cAmt: { flex: 1.4, textAlign: rtl ? 'left' : 'right' },
    total: {
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      marginTop: 8,
      fontWeight: 'bold',
      fontSize: 11,
    },
    footer: {
      position: 'absolute',
      bottom: 24,
      left: 36,
      right: 36,
      fontSize: 7.5,
      color: '#6b7280',
      flexDirection: rtl ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      borderTopWidth: 0.5,
      borderTopColor: '#d1d5db',
      paddingTop: 4,
    },
  });
  return (
    <Document title={`${L.pdf.depositSlipTitle} ${formatDisplayDate(depositDate, locale)}`}>
      <Page size="A4" style={styles.page}>
        <View
          style={[
            styles.between,
            { marginBottom: 12, borderBottomWidth: 2, borderBottomColor: '#1e3a8a', paddingBottom: 8 },
          ]}
        >
          <View>
            <Text style={{ fontWeight: 'bold', fontSize: 13, color: '#1e3a8a' }}>{company.name}</Text>
            {company.address ? <Text style={styles.muted}>{company.address}</Text> : null}
            {company.city ? <Text style={styles.muted}>{company.city}</Text> : null}
            {company.ice ? (
              <Text style={styles.muted}>
                {L.pdf.ice} : {company.ice}
              </Text>
            ) : null}
          </View>
          <View>
            <Text style={styles.title}>{L.pdf.depositSlipTitle}</Text>
            <Text style={{ marginTop: 4, textAlign: rtl ? 'left' : 'right' }}>
              {L.pdf.depositSlipDate} : {formatDisplayDate(depositDate, locale)}
            </Text>
          </View>
        </View>

        <View style={styles.box}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.muted}>{L.pdf.depositSlipBank}</Text>
              <Text style={{ fontWeight: 'bold' }}>{bank?.bankName || '—'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.muted}>{L.pdf.depositSlipAccount}</Text>
              <Text>
                {bank?.label ? `${bank.label} — ` : ''}
                {bank ? bank.rib.replace(/(\d{4})(?=\d)/g, '$1 ') : '—'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.th}>
          <Text style={styles.cType}>{L.pdf.instrumentType}</Text>
          <Text style={styles.cNum}>{L.pdf.instrumentNumber}</Text>
          <Text style={styles.cDrawer}>{L.pdf.drawer}</Text>
          <Text style={styles.cBank}>{L.pdf.bank}</Text>
          <Text style={styles.cDue}>{L.pdf.maturity}</Text>
          <Text style={styles.cAmt}>{L.pdf.amount}</Text>
        </View>
        {instruments.map((i, idx) => (
          <View key={idx} style={styles.tr} wrap={false}>
            <Text style={styles.cType}>{L.enums.instrumentType[i.type]}</Text>
            <Text style={styles.cNum}>{i.number}</Text>
            <Text style={styles.cDrawer}>{i.drawer}</Text>
            <Text style={styles.cBank}>{i.bankName || '—'}</Text>
            <Text style={styles.cDue}>{formatDisplayDate(i.dueDate, locale)}</Text>
            <Text style={styles.cAmt}>{money(i.amountCents)}</Text>
          </View>
        ))}
        <View style={styles.total}>
          <Text>
            {L.pdf.itemsCount} : {instruments.length}
          </Text>
          <Text>
            {L.pdf.total} : {money(total)}
          </Text>
        </View>

        <View
          style={{
            marginTop: 40,
            flexDirection: rtl ? 'row-reverse' : 'row',
            justifyContent: 'space-between',
          }}
        >
          <Text style={styles.muted}>{L.pdf.signature}</Text>
        </View>

        <Text style={styles.footer} fixed>
          <Text>{L.pdf.generatedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `${L.pdf.page} ${pageNumber} / ${totalPages}`} />
        </Text>
      </Page>
    </Document>
  );
}

export async function renderDepositSlipPdf(props: DepositSlipProps): Promise<Buffer> {
  ensurePdfFonts();
  return renderToBuffer(<DepositSlipDocument {...props} />);
}
