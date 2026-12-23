import crypto from 'node:crypto';
import net from 'node:net';
import type { ConnectivityTestResult } from '../../shared/contracts';
import { redactString } from '../core/logger';

const MAX_RTSP_HEADER_BYTES = 32 * 1024;

export interface TcpProbeResult {
  reachable: boolean;
  latencyMs: number | null;
  error?: string;
}

export function probeTcpPort(host: string, port: number, timeoutMs = 4000): Promise<TcpProbeResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (result: TcpProbeResult) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      finish({
        reachable: true,
        latencyMs: Date.now() - started,
      });
    });

    socket.once('timeout', () => {
      finish({
        reachable: false,
        latencyMs: null,
        error: `Connection timed out after ${timeoutMs}ms (${host}:${port})`,
      });
    });

    socket.once('error', (err: NodeJS.ErrnoException) => {
      finish({
        reachable: false,
        latencyMs: null,
        error: redactString(err.code ? `${err.code}: ${err.message}` : err.message),
      });
    });

    socket.connect(port, host);
  });
}

export interface AuthChallenge {
  scheme: string;
  params: Record<string, string>;
}

/**
 * Parses key=value or key="quoted, value" auth-param lists robustly,
 * respecting escaped characters inside double-quoted strings.
 */
function parseChallengeParams(paramString: string): { params: Record<string, string>; valid: boolean } {
  const params: Record<string, string> = {};
  let i = 0;
  const len = paramString.length;

  const skipWhitespaceAndCommas = () => {
    while (i < len && (paramString[i] === ' ' || paramString[i] === '\t' || paramString[i] === ',')) {
      i++;
    }
  };

  while (i < len) {
    skipWhitespaceAndCommas();
    if (i >= len) break;

    const keyStart = i;
    while (i < len && /[A-Za-z0-9_-]/.test(paramString[i])) {
      i++;
    }
    const key = paramString.slice(keyStart, i).toLowerCase();
    if (!key) {
      return { params, valid: false };
    }

    while (i < len && (paramString[i] === ' ' || paramString[i] === '\t')) i++;
    if (i >= len || paramString[i] !== '=') {
      return { params, valid: false };
    }
    i++; // consume '='
    while (i < len && (paramString[i] === ' ' || paramString[i] === '\t')) i++;

    let value = '';
    if (i < len && paramString[i] === '"') {
      i++; // consume opening quote
      let closed = false;
      while (i < len) {
        const ch = paramString[i];
        if (ch === '\\' && i + 1 < len) {
          value += paramString[i + 1];
          i += 2;
          continue;
        }
        if (ch === '"') {
          i++; // consume closing quote
          closed = true;
          break;
        }
        value += ch;
        i++;
      }
      if (!closed) {
        return { params, valid: false };
      }
    } else {
      const valStart = i;
      while (i < len && paramString[i] !== ',' && paramString[i] !== ' ' && paramString[i] !== '\t') {
        i++;
      }
      value = paramString.slice(valStart, i);
      if (!value) {
        return { params, valid: false };
      }
    }

    params[key] = value;

    while (i < len && (paramString[i] === ' ' || paramString[i] === '\t')) i++;
    if (i < len) {
      if (paramString[i] === ',') {
        i++;
      } else {
        return { params, valid: false };
      }
    }
  }

  return { params, valid: true };
}

/**
 * Parses one or more WWW-Authenticate header values into structured challenges.
 */
export function parseAuthenticateChallenges(headerValues: string[]): {
  challenges: AuthChallenge[];
  malformed: boolean;
} {
  const challenges: AuthChallenge[] = [];
  let malformed = false;

  for (const rawHeader of headerValues) {
    const trimmed = rawHeader.trim();
    if (!trimmed) {
      malformed = true;
      continue;
    }

    const spaceIdx = trimmed.search(/\s/);
    if (spaceIdx === -1) {
      // Bare scheme without parameters is malformed for Basic/Digest
      malformed = true;
      continue;
    }

    const scheme = trimmed.slice(0, spaceIdx).toLowerCase();
    const rest = trimmed.slice(spaceIdx + 1).trim();
    const parsed = parseChallengeParams(rest);
    if (!parsed.valid) {
      malformed = true;
      continue;
    }

    challenges.push({ scheme, params: parsed.params });
  }

  return { challenges, malformed };
}

function hashDigest(algorithm: 'md5' | 'sha256', input: string): string {
  return crypto.createHash(algorithm).update(input, 'utf8').digest('hex');
}

function escapeQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export type DigestBuildResult =
  | { ok: true; header: string }
  | { ok: false; error: string };

/**
 * Builds an RFC 2617 / RFC 7616 Digest Authorization header supporting:
 * - Algorithms: MD5 (default), MD5-sess, SHA-256, SHA-256-sess
 * - qop="auth" (including multi-option qop="auth,auth-int") and legacy no-qop
 * - opaque parameter preservation
 * Rejects unsupported algorithms, unsupported qop-only challenges, and missing realm/nonce safely.
 */
export function buildDigestAuthorizationHeader(params: {
  challenge: Record<string, string>;
  method: string;
  uri: string;
  username: string;
  password: string;
  nc?: string;
  cnonce?: string;
}): DigestBuildResult {
  const realm = params.challenge['realm'];
  const nonce = params.challenge['nonce'];
  if (!realm || !nonce) {
    return {
      ok: false,
      error: 'Malformed RTSP Digest challenge: missing required realm or nonce parameter.',
    };
  }

  const rawAlg = (params.challenge['algorithm'] || 'MD5').trim();
  const normalizedAlg = rawAlg.toUpperCase();

  let hashAlg: 'md5' | 'sha256';
  let isSess = false;

  if (normalizedAlg === 'MD5') {
    hashAlg = 'md5';
  } else if (normalizedAlg === 'MD5-SESS') {
    hashAlg = 'md5';
    isSess = true;
  } else if (normalizedAlg === 'SHA-256') {
    hashAlg = 'sha256';
  } else if (normalizedAlg === 'SHA-256-SESS') {
    hashAlg = 'sha256';
    isSess = true;
  } else {
    return {
      ok: false,
      error: `Unsupported RTSP Digest challenge algorithm "${rawAlg}". Supported algorithms: MD5, MD5-sess, SHA-256, SHA-256-sess.`,
    };
  }

  const rawQop = params.challenge['qop'];
  let selectedQop: 'auth' | null = null;
  if (rawQop !== undefined) {
    const tokens = rawQop
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.includes('auth')) {
      selectedQop = 'auth';
    } else {
      return {
        ok: false,
        error: `Unsupported RTSP Digest qop "${rawQop}". Only "auth" or legacy no-qop is supported.`,
      };
    }
  }

  const cnonce = params.cnonce ?? crypto.randomBytes(16).toString('hex');
  const nc = params.nc ?? '00000001';

  let ha1 = hashDigest(hashAlg, `${params.username}:${realm}:${params.password}`);
  if (isSess) {
    ha1 = hashDigest(hashAlg, `${ha1}:${nonce}:${cnonce}`);
  }

  const ha2 = hashDigest(hashAlg, `${params.method}:${params.uri}`);

  const response =
    selectedQop === 'auth'
      ? hashDigest(hashAlg, `${ha1}:${nonce}:${nc}:${cnonce}:auth:${ha2}`)
      : hashDigest(hashAlg, `${ha1}:${nonce}:${ha2}`);

  const fields = [
    `username="${escapeQuoted(params.username)}"`,
    `realm="${escapeQuoted(realm)}"`,
    `nonce="${escapeQuoted(nonce)}"`,
    `uri="${escapeQuoted(params.uri)}"`,
    `response="${response}"`,
  ];

  if (params.challenge['algorithm']) {
    fields.push(`algorithm=${rawAlg}`);
  }
  if (selectedQop === 'auth') {
    fields.push(`qop=auth`, `nc=${nc}`, `cnonce="${escapeQuoted(cnonce)}"`);
  }
  if (params.challenge['opaque']) {
    fields.push(`opaque="${escapeQuoted(params.challenge['opaque'])}"`);
  }

  return {
    ok: true,
    header: `Digest ${fields.join(', ')}`,
  };
}

interface RtspRawResponse {
  statusCode: number;
  statusText: string;
  headers: Record<string, string[]>;
  latencyMs: number;
}

function sendRtspOptionsOnce(
  host: string,
  port: number,
  uri: string,
  cseq: number,
  authHeader: string | null,
  timeoutMs: number
): Promise<RtspRawResponse> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const socket = new net.Socket();
    let buffer = '';
    let settled = false;

    const finish = (err: Error | null, data?: RtspRawResponse) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      if (err) reject(err);
      else resolve(data!);
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      const lines = [
        `OPTIONS ${uri} RTSP/1.0`,
        `CSeq: ${cseq}`,
        `User-Agent: NDS-Vision/0.1`,
      ];
      if (authHeader) {
        lines.push(`Authorization: ${authHeader}`);
      }
      lines.push('', '');
      socket.write(lines.join('\r\n'));
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (Buffer.byteLength(buffer, 'utf8') > MAX_RTSP_HEADER_BYTES) {
        finish(new Error('RTSP response headers exceeded safety limit (32 KB)'));
        return;
      }

      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;

      const headerBlock = buffer.slice(0, headerEnd);
      const lines = headerBlock.split('\r\n');
      const statusLine = lines[0] || '';
      const match = /^RTSP\/\d+\.\d+\s+(\d{3})\s*(.*)$/i.exec(statusLine);
      if (!match) {
        finish(new Error(`Invalid RTSP response status line: ${redactString(statusLine.slice(0, 80))}`));
        return;
      }

      const headers: Record<string, string[]> = {};
      for (const line of lines.slice(1)) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const name = line.slice(0, idx).trim().toLowerCase();
          const val = line.slice(idx + 1).trim();
          if (!headers[name]) headers[name] = [];
          headers[name].push(val);
        }
      }

      finish(null, {
        statusCode: Number(match[1]),
        statusText: match[2] || '',
        headers,
        latencyMs: Date.now() - started,
      });
    });

    socket.once('timeout', () => {
      finish(new Error(`RTSP OPTIONS timed out after ${timeoutMs}ms (${host}:${port})`));
    });

    socket.once('error', (err: NodeJS.ErrnoException) => {
      finish(new Error(redactString(err.code ? `${err.code}: ${err.message}` : err.message)));
    });

    socket.once('close', () => {
      if (!settled) {
        finish(new Error(`Connection closed by ${host}:${port} before RTSP response`));
      }
    });

    socket.connect(port, host);
  });
}

export async function probeRtspEndpoint(params: {
  host: string;
  port: number;
  rtspUrl?: string | null;
  username?: string;
  password?: string | null;
  timeoutMs?: number;
}): Promise<ConnectivityTestResult> {
  const checkedAt = new Date().toISOString();
  const timeoutMs = params.timeoutMs ?? 5000;

  let targetHost = params.host;
  let targetPort = params.port;
  let requestUri = `rtsp://${params.host}:${params.port}/`;

  if (params.rtspUrl) {
    try {
      const parsed = new URL(params.rtspUrl);
      if (parsed.protocol !== 'rtsp:' && parsed.protocol !== 'rtsps:') {
        return {
          reachable: false,
          authenticated: false,
          probeType: 'failed',
          protocol: 'RTSP',
          latencyMs: null,
          message: 'Invalid RTSP URL protocol',
          checkedAt,
        };
      }
      if (parsed.hostname) targetHost = parsed.hostname;
      if (parsed.port) targetPort = Number(parsed.port);
      // Strip embedded credentials before placing URI on the RTSP request line
      requestUri = `rtsp://${targetHost}:${targetPort}${parsed.pathname || '/'}${parsed.search || ''}`;
    } catch {
      return {
        reachable: false,
        authenticated: false,
        probeType: 'failed',
        protocol: 'RTSP',
        latencyMs: null,
        message: 'Invalid RTSP URL syntax',
        checkedAt,
      };
    }
  }

  try {
    let response = await sendRtspOptionsOnce(targetHost, targetPort, requestUri, 1, null, timeoutMs);
    let usedAuth = false;

    if (response.statusCode === 401) {
      const serverHeader = response.headers['server']?.[0] ?? null;
      const wwwAuthHeaders = response.headers['www-authenticate'] ?? [];

      if (wwwAuthHeaders.length === 0) {
        return {
          reachable: false,
          authenticated: false,
          probeType: 'failed',
          protocol: 'RTSP',
          latencyMs: response.latencyMs,
          statusCode: 401,
          serverHeader,
          requiresAuth: true,
          message: 'RTSP server returned 401 Unauthorized without a WWW-Authenticate challenge header.',
          checkedAt,
        };
      }

      const { challenges, malformed } = parseAuthenticateChallenges(wwwAuthHeaders);
      const digestChallenge = challenges.find((c) => c.scheme === 'digest');
      const basicChallenge = challenges.find((c) => c.scheme === 'basic');

      if (!digestChallenge && !basicChallenge) {
        const unsupportedScheme = challenges[0]?.scheme;
        const msg = unsupportedScheme
          ? `Unsupported RTSP authentication scheme "${unsupportedScheme}".`
          : malformed
            ? 'Malformed RTSP WWW-Authenticate challenge header.'
            : 'RTSP server returned an unrecognized authentication challenge.';
        return {
          reachable: false,
          authenticated: false,
          probeType: 'failed',
          protocol: 'RTSP',
          latencyMs: response.latencyMs,
          statusCode: 401,
          serverHeader,
          requiresAuth: true,
          message: msg,
          checkedAt,
        };
      }

      if (!params.username || !params.password) {
        return {
          reachable: false,
          authenticated: false,
          probeType: 'failed',
          protocol: 'RTSP',
          latencyMs: response.latencyMs,
          statusCode: 401,
          serverHeader,
          requiresAuth: true,
          message:
            'RTSP server requires authentication (401 Unauthorized). Configure username and password.',
          checkedAt,
        };
      }

      let authHeader: string;
      if (digestChallenge) {
        const built = buildDigestAuthorizationHeader({
          challenge: digestChallenge.params,
          method: 'OPTIONS',
          uri: requestUri,
          username: params.username,
          password: params.password,
        });
        if (!built.ok) {
          return {
            reachable: false,
            authenticated: false,
            probeType: 'failed',
            protocol: 'RTSP',
            latencyMs: response.latencyMs,
            statusCode: 401,
            serverHeader,
            requiresAuth: true,
            message: built.error,
            checkedAt,
          };
        }
        authHeader = built.header;
      } else {
        const token = Buffer.from(`${params.username}:${params.password}`, 'utf8').toString('base64');
        authHeader = `Basic ${token}`;
      }

      usedAuth = true;
      response = await sendRtspOptionsOnce(targetHost, targetPort, requestUri, 2, authHeader, timeoutMs);
    }

    const serverHeader = response.headers['server']?.[0] ?? null;

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return {
        reachable: true,
        authenticated: usedAuth,
        probeType: usedAuth ? 'rtsp_authenticated' : 'rtsp_unauthenticated',
        protocol: 'RTSP',
        latencyMs: response.latencyMs,
        statusCode: response.statusCode,
        serverHeader,
        requiresAuth: false,
        message: usedAuth
          ? `RTSP authentication succeeded (${response.statusCode} ${response.statusText})`.trim()
          : `RTSP endpoint responded ${response.statusCode} ${response.statusText} (no authentication required)`.trim(),
        checkedAt,
      };
    }

    if (response.statusCode === 401) {
      return {
        reachable: false,
        authenticated: false,
        probeType: 'failed',
        protocol: 'RTSP',
        latencyMs: response.latencyMs,
        statusCode: 401,
        serverHeader,
        requiresAuth: true,
        message: 'RTSP server reached, but authentication failed (401 Unauthorized). Check username and password.',
        checkedAt,
      };
    }

    return {
      reachable: false,
      authenticated: false,
      probeType: 'failed',
      protocol: 'RTSP',
      latencyMs: response.latencyMs,
      statusCode: response.statusCode,
      serverHeader,
      message: `RTSP server responded with status ${response.statusCode} ${response.statusText}`.trim(),
      checkedAt,
    };
  } catch (err) {
    return {
      reachable: false,
      authenticated: false,
      probeType: 'failed',
      protocol: 'RTSP',
      latencyMs: null,
      message: redactString(err instanceof Error ? err.message : String(err)),
      checkedAt,
    };
  }
}
