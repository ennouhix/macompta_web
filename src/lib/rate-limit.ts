/**
 * Limitation de débit en mémoire (fenêtre glissante simple).
 * Suffisant pour un déploiement mono-instance ; pour plusieurs instances, remplacer
 * le stockage par Redis/PostgreSQL (documenté dans docs/DECISIONS.md).
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

export function rateLimitConfig() {
  return {
    max: Number(process.env.AUTH_RATE_LIMIT_MAX || 10),
    windowSec: Number(process.env.AUTH_RATE_LIMIT_WINDOW_SEC || 300),
  };
}

export function checkRateLimit(
  key: string,
  max?: number,
  windowSec?: number,
): { allowed: boolean; retryAfterSec: number } {
  const cfg = rateLimitConfig();
  const limit = max ?? cfg.max;
  const windowMs = (windowSec ?? cfg.windowSec) * 1000;
  const now = Date.now();
  if (buckets.size > MAX_KEYS) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}

export function isRateLimited(key: string, max?: number, _windowSec?: number): boolean {
  const cfg = rateLimitConfig();
  const limit = max ?? cfg.max;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) return false;
  return bucket.count + 1 > limit;
}

export function clearAllRateLimits(): void {
  buckets.clear();
}
