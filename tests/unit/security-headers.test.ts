import { describe, expect, it } from 'vitest';
import { buildSecurityHeaders, isHstsEnabled } from '@/lib/security-headers';

function headerMap(headers: { key: string; value: string }[]): Map<string, string> {
  return new Map(headers.map((h) => [h.key, h.value]));
}

describe('en-têtes de sécurité HTTP', () => {
  it('production : HSTS activé par défaut et CSP sans unsafe-eval', () => {
    expect(isHstsEnabled({ NODE_ENV: 'production' })).toBe(true);
    const h = headerMap(buildSecurityHeaders({ NODE_ENV: 'production' }));
    expect(h.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
    const csp = h.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(h.get('X-Frame-Options')).toBe('DENY');
    expect(h.get('X-Content-Type-Options')).toBe('nosniff');
    expect(h.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(h.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
  });

  it('développement : pas de HSTS par défaut, unsafe-eval autorisé', () => {
    expect(isHstsEnabled({ NODE_ENV: 'development' })).toBe(false);
    const h = headerMap(buildSecurityHeaders({ NODE_ENV: 'development' }));
    expect(h.has('Strict-Transport-Security')).toBe(false);
    expect(h.get('Content-Security-Policy')).toContain('unsafe-eval');
  });

  it('ENABLE_HSTS force ou désactive HSTS', () => {
    expect(isHstsEnabled({ NODE_ENV: 'production', ENABLE_HSTS: 'false' })).toBe(false);
    expect(isHstsEnabled({ NODE_ENV: 'development', ENABLE_HSTS: 'true' })).toBe(true);
    const off = headerMap(buildSecurityHeaders({ NODE_ENV: 'production', ENABLE_HSTS: 'false' }));
    expect(off.has('Strict-Transport-Security')).toBe(false);
    const on = headerMap(buildSecurityHeaders({ NODE_ENV: 'development', ENABLE_HSTS: 'true' }));
    expect(on.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
  });
});
