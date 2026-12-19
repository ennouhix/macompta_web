/**
 * En-têtes de sécurité HTTP, partagés entre next.config.ts et les tests.
 * HSTS est activé par défaut en production, forçable via ENABLE_HSTS=true/false.
 * CSP : 'unsafe-eval' est réservé au développement ; 'unsafe-inline' reste requis
 * par les scripts d'amorçage Next.js en l'absence de nonces (voir docs/SECURITY.md).
 */

export interface SecurityHeaderEnv {
  NODE_ENV?: string;
  ENABLE_HSTS?: string;
}

export interface SecurityHeader {
  key: string;
  value: string;
}

export function isHstsEnabled(env: SecurityHeaderEnv = process.env): boolean {
  const flag = (env.ENABLE_HSTS ?? '').trim().toLowerCase();
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return env.NODE_ENV === 'production';
}

export function buildSecurityHeaders(env: SecurityHeaderEnv = process.env): SecurityHeader[] {
  const isDev = env.NODE_ENV !== 'production';
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";
  const headers: SecurityHeader[] = [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
    {
      key: 'Content-Security-Policy',
      value: [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "object-src 'self' blob:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    },
  ];
  if (isHstsEnabled(env)) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=31536000; includeSubDomains',
    });
  }
  return headers;
}
