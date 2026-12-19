import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkRateLimit,
  clearAllRateLimits,
  isRateLimited,
  pruneRateLimits,
  rateLimitConfig,
  rateLimitStore,
  resetRateLimit,
} from '@/lib/rate-limit';

describe('limitation de débit — stockage mémoire', () => {
  const previousStore = process.env.RATE_LIMIT_STORE;
  const previousMax = process.env.AUTH_RATE_LIMIT_MAX;
  const previousWindow = process.env.AUTH_RATE_LIMIT_WINDOW_SEC;

  beforeEach(() => {
    process.env.RATE_LIMIT_STORE = 'memory';
    clearAllRateLimits();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearAllRateLimits();
    if (previousStore === undefined) delete process.env.RATE_LIMIT_STORE;
    else process.env.RATE_LIMIT_STORE = previousStore;
    if (previousMax === undefined) delete process.env.AUTH_RATE_LIMIT_MAX;
    else process.env.AUTH_RATE_LIMIT_MAX = previousMax;
    if (previousWindow === undefined) delete process.env.AUTH_RATE_LIMIT_WINDOW_SEC;
    else process.env.AUTH_RATE_LIMIT_WINDOW_SEC = previousWindow;
  });

  it('sélectionne le stockage configuré et lit les paramètres', () => {
    expect(rateLimitStore()).toBe('memory');
    process.env.AUTH_RATE_LIMIT_MAX = '3';
    process.env.AUTH_RATE_LIMIT_WINDOW_SEC = '60';
    expect(rateLimitConfig()).toEqual({ max: 3, windowSec: 60 });
    delete process.env.RATE_LIMIT_STORE;
    expect(rateLimitStore()).toBe('postgres');
  });

  it('incrémente puis bloque au-delà de la limite, et se réinitialise', async () => {
    expect((await checkRateLimit('login:ip:user', 2, 60)).allowed).toBe(true);
    expect((await checkRateLimit('login:ip:user', 2, 60)).allowed).toBe(true);
    expect(await isRateLimited('login:ip:user', 2)).toBe(true);
    const blocked = await checkRateLimit('login:ip:user', 2, 60);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    await resetRateLimit('login:ip:user');
    expect(await isRateLimited('login:ip:user', 2)).toBe(false);
    expect((await checkRateLimit('login:ip:user', 2, 60)).allowed).toBe(true);
  });

  it('purge les compteurs expirés', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T10:00:00.000Z'));
    await checkRateLimit('expire:1', 5, 1);
    await checkRateLimit('expire:2', 5, 60);
    vi.setSystemTime(new Date('2026-12-19T10:00:02.000Z'));
    expect(await pruneRateLimits()).toBe(1);
    // La clé encore valide n'est pas supprimée
    expect(await pruneRateLimits()).toBe(0);
  });
});
