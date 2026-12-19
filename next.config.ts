import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { buildSecurityHeaders } from './src/lib/security-headers';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  experimental: {
    serverActions: { bodySizeLimit: '6mb' },
  },
  serverExternalPackages: ['@react-pdf/renderer', 'pdfkit', 'argon2', 'exceljs', 'nodemailer'],
  outputFileTracingIncludes: {
    '/**': [
      './src/assets/fonts/**/*',
      './node_modules/pdfkit/js/standard-fonts/**/*',
      './node_modules/generator-function/**/*',
      './node_modules/async-function/**/*',
    ],
  },
  async headers() {
    return [{ source: '/(.*)', headers: buildSecurityHeaders() }];
  },
};

export default withNextIntl(nextConfig);
