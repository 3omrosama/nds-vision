export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  component: string;
  message: string;
  meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN = /(password|passwd|pwd|secret|token|authorization|credential|authheader|apikey|api_key)/i;
const URI_CREDENTIALS_PATTERN = /((?:rtsp|rtsps|http|https):\/\/[^:\s/]+:)([^@\s/]+)(@)/gi;

export function redactString(input: string): string {
  return input.replace(URI_CREDENTIALS_PATTERN, '$1***REDACTED***$3');
}

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[MaxDepth]';
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1));
  }
  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '***REDACTED***';
    } else {
      output[key] = redactObject(val, depth + 1);
    }
  }
  return output;
}

export class Logger {
  private readonly component: string;
  private readonly sink: (entry: LogEntry) => void;

  constructor(component: string, sink?: (entry: LogEntry) => void) {
    this.component = component;
    this.sink =
      sink ??
      ((entry: LogEntry) => {
        const line = JSON.stringify(entry);
        if (entry.level === 'error') {
          console.error(line);
        } else if (entry.level === 'warn') {
          console.warn(line);
        } else {
          console.log(line);
        }
      });
  }

  child(subComponent: string): Logger {
    return new Logger(`${this.component}:${subComponent}`, this.sink);
  }

  private emit(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      component: this.component,
      message: redactString(message),
      ...(meta ? { meta: redactObject(meta) as Record<string, unknown> } : {}),
    };
    this.sink(entry);
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    this.emit('debug', message, meta);
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.emit('info', message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.emit('warn', message, meta);
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.emit('error', message, meta);
  }
}
