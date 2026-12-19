import { prisma } from '@/lib/db';
import { forCompany } from '@/lib/tenant';
import { writeAudit } from '@/lib/audit';
import { deleteStorageFile } from '@/lib/storage';
import { logInfo } from '@/lib/logger';

export interface PurgeSummary {
  companies: number;
  attachments: number;
  archives: number;
}

/**
 * Purge les stockages au-delà des durées de rétention paramétrées par société.
 *  - pièces jointes : suppression du fichier + de la ligne Attachment (0 = illimité) ;
 *  - archives e-facturation : suppression du fichier + archivedPath remis à null (0 = illimité),
 *    le journal e-facturation restant conservé pour la traçabilité.
 * Chaque société purgée est auditée (action PURGE).
 */
export async function purgeExpiredStorage(now: Date = new Date()): Promise<PurgeSummary> {
  const summary: PurgeSummary = { companies: 0, attachments: 0, archives: 0 };
  const companies = await prisma.company.findMany({
    select: {
      id: true,
      attachmentRetentionDays: true,
      archiveRetentionDays: true,
    },
  });
  for (const company of companies) {
    if (company.attachmentRetentionDays <= 0 && company.archiveRetentionDays <= 0) continue;
    const db = forCompany(company.id);
    let attachmentsPurged = 0;
    let archivesPurged = 0;

    if (company.attachmentRetentionDays > 0) {
      const cutoff = new Date(now.getTime() - company.attachmentRetentionDays * 86_400_000);
      const expired = await db.attachment.findMany({
        where: { createdAt: { lt: cutoff } },
        select: { id: true, storageKey: true },
      });
      for (const att of expired) {
        await deleteStorageFile(att.storageKey);
        await db.attachment.delete({ where: { id: att.id } });
        attachmentsPurged++;
      }
    }

    if (company.archiveRetentionDays > 0) {
      const cutoff = new Date(now.getTime() - company.archiveRetentionDays * 86_400_000);
      const expired = await db.eInvoiceLog.findMany({
        where: { archivedPath: { not: null }, createdAt: { lt: cutoff } },
        select: { id: true, archivedPath: true },
      });
      for (const log of expired) {
        if (log.archivedPath) await deleteStorageFile(log.archivedPath);
        await db.eInvoiceLog.update({ where: { id: log.id }, data: { archivedPath: null } });
        archivesPurged++;
      }
    }

    if (attachmentsPurged > 0 || archivesPurged > 0) {
      summary.companies++;
      summary.attachments += attachmentsPurged;
      summary.archives += archivesPurged;
      await writeAudit(db, company.id, {
        action: 'PURGE',
        entityType: 'Retention',
        entityId: company.id,
        summary: `Purge rétention : ${attachmentsPurged} pièce(s) jointe(s), ${archivesPurged} archive(s) e-facture`,
        metadata: {
          attachmentsPurged,
          archivesPurged,
          attachmentRetentionDays: company.attachmentRetentionDays,
          archiveRetentionDays: company.archiveRetentionDays,
        },
      });
      logInfo('retention_purge', { companyId: company.id, attachmentsPurged, archivesPurged });
    }
  }
  return summary;
}
