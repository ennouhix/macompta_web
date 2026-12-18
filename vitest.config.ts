import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.ts'],
      fileParallelism: false,
      testTimeout: 30000,
      hookTimeout: 60000,
      env: {
        // Les variables d'environnement explicites (CI, shell) priment sur les fichiers .env
        DATABASE_URL: process.env.DATABASE_URL || env.DATABASE_URL || '',
        AUTH_SECRET:
          process.env.AUTH_SECRET || env.AUTH_SECRET || 'test-secret-test-secret-test-secret-1234567890',
        CRON_SECRET: process.env.CRON_SECRET || env.CRON_SECRET || 'test-cron-secret',
        STORAGE_DIR: process.env.STORAGE_DIR || env.STORAGE_DIR || './storage-test',
        SMTP_HOST: process.env.SMTP_HOST || env.SMTP_HOST || 'localhost',
        SMTP_PORT: process.env.SMTP_PORT || env.SMTP_PORT || '18025',
        MAIL_FROM: process.env.MAIL_FROM || env.MAIL_FROM || 'MaCompta Test <no-reply@macompta.local>',
        NEXT_PUBLIC_APP_URL:
          process.env.NEXT_PUBLIC_APP_URL || env.NEXT_PUBLIC_APP_URL || 'http://localhost:13000',
      },
    },
  };
});
