import { describe, expect, it } from 'vitest';
import { formatLogLine, redactValue } from '@/lib/logger';

describe('journalisation structurée JSON', () => {
  it('émet une ligne JSON horodatée avec contexte expurgé', () => {
    const line = formatLogLine(
      'warn',
      'auth_rate_limited',
      {
        email: 'demo@macompta.ma',
        password: 'secret-value',
        token: 'tok-123',
        cookie: 'session=cookie-value',
        authorization: 'Bearer xyz',
        smtpPassword: 'smtp-secret',
        nested: { apiKey: 'key-123', safe: 'ok' },
        list: [{ secret: 'nested-secret', label: 'visible' }],
      },
      new Date('2026-12-19T10:11:12.000Z'),
    );
    const parsed = JSON.parse(line) as {
      timestamp: string;
      level: string;
      message: string;
      context: Record<string, unknown>;
    };
    expect(parsed.timestamp).toBe('2026-12-19T10:11:12.000Z');
    expect(parsed.level).toBe('warn');
    expect(parsed.message).toBe('auth_rate_limited');
    expect(parsed.context.email).toBe('demo@macompta.ma');
    expect(parsed.context.password).toBe('[REDACTED]');
    expect(parsed.context.token).toBe('[REDACTED]');
    expect(parsed.context.cookie).toBe('[REDACTED]');
    expect(parsed.context.authorization).toBe('[REDACTED]');
    expect(parsed.context.smtpPassword).toBe('[REDACTED]');
    expect(parsed.context.nested).toEqual({ apiKey: '[REDACTED]', safe: 'ok' });
    expect(parsed.context.list).toEqual([{ secret: '[REDACTED]', label: 'visible' }]);
  });

  it('sérialise les erreurs sans exposer les secrets et tronque la profondeur', () => {
    const error = Object.assign(new Error('boom'), { code: 'P2025' });
    expect(redactValue(error)).toEqual({ name: 'Error', message: 'boom', code: 'P2025' });
    expect(redactValue(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');

    let deep: Record<string, unknown> = { value: 'fin' };
    for (let i = 0; i < 10; i++) deep = { next: deep };
    const serialized = JSON.stringify(redactValue(deep));
    expect(serialized).toContain('[TRUNCATED]');
  });

  it('sans contexte, la ligne reste un JSON valide minimal', () => {
    const parsed = JSON.parse(formatLogLine('info', 'cron_run')) as Record<string, unknown>;
    expect(parsed).toEqual({
      timestamp: expect.any(String),
      level: 'info',
      message: 'cron_run',
    });
  });
});
