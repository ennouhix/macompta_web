/**
 * Journalisation structurée JSON (une ligne par événement).
 * Aucune donnée sensible n'est écrite : les clés sensibles et secrets sont expurgés.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEY = /(pass(word|wd)?|secret|token|authorization|cookie|api[-_]?key|smtp)/i;
const MAX_DEPTH = 6;

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    const errCode = (value as unknown as { code?: unknown }).code;
    return {
      name: value.name,
      message: value.message,
      ...(typeof errCode === 'string' ? { code: errCode } : {}),
    };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactValue(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

export function formatLogLine(
  level: LogLevel,
  message: string,
  context?: Record<string, unknown>,
  now: Date = new Date(),
): string {
  const entry: Record<string, unknown> = {
    timestamp: now.toISOString(),
    level,
    message,
  };
  if (context && Object.keys(context).length > 0) entry.context = redactValue(context);
  return JSON.stringify(entry);
}

function emit(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  const line = `${formatLogLine(level, message, context)}\n`;
  if (level === 'error' || level === 'warn') process.stderr.write(line);
  else process.stdout.write(line);
}

export function logDebug(message: string, context?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test') return;
  emit('debug', message, context);
}

export function logInfo(message: string, context?: Record<string, unknown>): void {
  emit('info', message, context);
}

export function logWarn(message: string, context?: Record<string, unknown>): void {
  emit('warn', message, context);
}

export function logError(message: string, context?: Record<string, unknown>): void {
  emit('error', message, context);
}
