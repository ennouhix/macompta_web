import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function storageRoot(): string {
  return path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
}

/** Résout un chemin relatif dans le stockage en interdisant toute traversée de répertoire. */
export function safeStoragePath(relativeKey: string): string {
  const root = storageRoot();
  const cleaned = relativeKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.split('/').some((seg) => seg === '..' || seg === '')) {
    throw new Error('INVALID_STORAGE_KEY');
  }
  const full = path.resolve(root, cleaned);
  if (!full.startsWith(root + path.sep) && full !== root) {
    throw new Error('INVALID_STORAGE_KEY');
  }
  return full;
}

export async function writeStorageFile(relativeKey: string, data: Buffer | string): Promise<string> {
  const full = safeStoragePath(relativeKey);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, data);
  return relativeKey;
}

export async function readStorageFile(relativeKey: string): Promise<Buffer> {
  const full = safeStoragePath(relativeKey);
  return fs.readFile(full);
}

export async function deleteStorageFile(relativeKey: string): Promise<void> {
  try {
    await fs.unlink(safeStoragePath(relativeKey));
  } catch {
    // fichier déjà absent : rien à faire
  }
}

export function newStorageKey(companyId: string, extension: string): string {
  const safeExt = extension
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
    .slice(0, 10);
  return `${companyId}/${randomUUID()}${safeExt ? `.${safeExt}` : ''}`;
}
