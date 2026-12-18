/**
 * Exécution planifiée en ligne de commande (alternative au cron HTTP /api/cron/run) :
 *  - rappels d'échéances (factures clients ouvertes et chèques/effets en cours),
 *  - traitement de la file de facturation électronique (MockProvider, aucun appel DGI réel).
 *
 * Usage : npm run cron:run
 */
import 'dotenv/config';
import { prisma } from '@/lib/db';
import { runAllReminders } from '@/lib/services/payments';
import { processPendingEInvoices } from '@/lib/services/einvoice';

async function main() {
  const reminders = await runAllReminders();
  const einvoice = await processPendingEInvoices();
  console.log(
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        reminders: reminders.map((r) => ({
          companyId: r.companyId,
          notifications: r.notifications,
          emails: r.emails,
          skipped: r.skipped,
        })),
        einvoice,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error('[cron] Échec :', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
