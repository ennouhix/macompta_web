import { prisma } from '@/lib/db';
import { logWarn } from '@/lib/logger';

/**
 * Limitation de débit.
 *
 * Stockage par défaut : PostgreSQL (table RateLimitBucket), partagé entre instances
 * et atomique via un UPSERT conditionnel. `RATE_LIMIT_STORE=memory` permet un stockage
 * local (tests unitaires / dépannage). En cas d'erreur base, repli mémoire avec log.
 */
type Bucket = { count: number; resetAt: number };

const memoryBuckets = new Map<string, Bucket>();
const MAX_MEMORY_KEYS = 10_000;

export type RateLimitStore = 'postgres' | 'memory';

export function rateLimitStore(): RateLimitStore {
  return (process.env.RATE_LIMIT_STORE ?? '').trim().toLowerCase() === 'memory' ? 'memory' : 'postgres';
}

export function rateLimitConfig() {
  return {
    max: Number(process.env.AUTH_RATE_LIMIT_MAX || 10),
    windowSec: Number(process.env.AUTH_RATE_LIMIT_WINDOW_SEC || 300),
  };
}

function memoryIsRateLimited(key: string, limit: number): boolean {
  const bucket = memoryBuckets.get(key);
  if (!bucket || bucket.resetAt <= Date.now()) return false;
  return bucket.count >= limit;
}

function memoryCheck(
  key: string,
  limit: number,
  windowSec: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (memoryBuckets.size > MAX_MEMORY_KEYS) {
    for (const [k, b] of memoryBuckets) if (b.resetAt <= now) memoryBuckets.delete(k);
  }
  const windowMs = windowSec * 1000;
  const bucket = memoryBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: 1 <= limit, retryAfterSec: 1 <= limit ? 0 : Math.ceil(windowMs / 1000) };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function postgresIsRateLimited(key: string, limit: number): Promise<boolean> {
  const bucket = await prisma.rateLimitBucket.findUnique({
    where: { key },
    select: { count: true, resetAt: true },
  });
  if (!bucket || bucket.resetAt.getTime() <= Date.now()) return false;
  return bucket.count >= limit;
}

async function postgresCheck(
  key: string,
  limit: number,
  windowSec: number,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowSec * 1000);
  const rows = await prisma.$queryRaw<Array<{ count: number; resetAt: Date }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "resetAt", "updatedAt")
    VALUES (${key}, 1, ${resetAt}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${resetAt}
        ELSE "RateLimitBucket"."resetAt"
      END,
      "updatedAt" = ${now}
    RETURNING "count", "resetAt"`;
  const row = rows[0];
  const allowed = row.count <= limit;
  const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000));
  return { allowed, retryAfterSec };
}

/** Vrai si la clé a atteint la limite (lecture seule, sans incrément). */
export async function isRateLimited(key: string, max?: number): Promise<boolean> {
  const limit = max ?? rateLimitConfig().max;
  if (rateLimitStore() === 'memory') return memoryIsRateLimited(key, limit);
  try {
    return await postgresIsRateLimited(key, limit);
  } catch (error) {
    logWarn('rate_limit_store_fallback', {
      store: 'postgres',
      operation: 'isRateLimited',
      error: error instanceof Error ? error.message : String(error),
    });
    return memoryIsRateLimited(key, limit);
  }
}

/** Incrémente le compteur (tentative échouée) et indique si l'appel reste autorisé. */
export async function checkRateLimit(
  key: string,
  max?: number,
  windowSec?: number,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const cfg = rateLimitConfig();
  const limit = max ?? cfg.max;
  const window = windowSec ?? cfg.windowSec;
  if (rateLimitStore() === 'memory') return memoryCheck(key, limit, window);
  try {
    return await postgresCheck(key, limit, window);
  } catch (error) {
    logWarn('rate_limit_store_fallback', {
      store: 'postgres',
      operation: 'checkRateLimit',
      error: error instanceof Error ? error.message : String(error),
    });
    return memoryCheck(key, limit, window);
  }
}

/** Réinitialise une clé (connexion réussie). */
export async function resetRateLimit(key: string): Promise<void> {
  memoryBuckets.delete(key);
  if (rateLimitStore() === 'memory') return;
  try {
    await prisma.rateLimitBucket.deleteMany({ where: { key } });
  } catch (error) {
    logWarn('rate_limit_store_fallback', {
      store: 'postgres',
      operation: 'resetRateLimit',
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Purge les compteurs expirés (tâche planifiée). Retourne le nombre de lignes supprimées. */
export async function pruneRateLimits(now: Date = new Date()): Promise<number> {
  let memoryRemoved = 0;
  for (const [k, b] of memoryBuckets) {
    if (b.resetAt <= now.getTime()) {
      memoryBuckets.delete(k);
      memoryRemoved++;
    }
  }
  if (rateLimitStore() === 'memory') return memoryRemoved;
  try {
    const res = await prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lte: now } } });
    return res.count;
  } catch (error) {
    logWarn('rate_limit_store_fallback', {
      store: 'postgres',
      operation: 'pruneRateLimits',
      error: error instanceof Error ? error.message : String(error),
    });
    return memoryRemoved;
  }
}

/** Vide le stockage mémoire (tests unitaires). */
export function clearAllRateLimits(): void {
  memoryBuckets.clear();
}
