import crypto from 'node:crypto';
import net from 'node:net';
import type { ConnectivityTestResult } from '../../shared/contracts';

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
        error: err.code ? `${err.code}: ${err.message}` : err.message,
      });
    });

    socket.connect(port, host);
  });
}

function md5(value: string): string {
  return crypto.createHash('md5').update(value).digest('hex');
}

function buildDigestHeader(
  wwwAuth: string,
  method: string,
  uri: string,
  username: string,
  password: string
): string | null {
  const realmMatch = /realm="([^"]+)"/i.exec(wwwAuth);
  const nonceMatch = /nonce="([^"]+)"/i.exec(wwwAuth);
  if (!realmMatch || !nonceMatch) return null;

  const realm = realmMatch[1];
  const nonce = nonceMatch[1];
  const ha1 = md5(`${username}:${realm}:${password}`);
  const ha2 = md5(`${method}:${uri}`);
  const response = md5(`${ha1}:${nonce}:${ha2}`);

  return `Digest username="${username}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
}

function sendRtspOptionsOnce(
  host: string,
  port: number,
  uri: string,
  cseq: number,
  authHeader: string | null,
  timeoutMs: number
): Promise<{
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  latencyMs: number;
}> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const socket = new net.Socket();
    let buffer = '';
    let settled = false;

    const finish = (err: Error | null, data?: { statusCode: number; statusText: string; headers: Record<string, string>; latencyMs: number }) => {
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
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;

      const headerBlock = buffer.slice(0, headerEnd);
      const lines = headerBlock.split('\r\n');
      const statusLine = lines[0] || '';
      const match = /^RTSP\/\d+\.\d+\s+(\d{3})\s*(.*)$/i.exec(statusLine);
      if (!match) {
        finish(new Error(`Invalid RTSP response header: ${statusLine.slice(0, 80)}`));
        return;
      }

      const headers: Record<string, string> = {};
      for (const line of lines.slice(1)) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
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
      finish(new Error(err.code ? `${err.code}: ${err.message}` : err.message));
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
      if (parsed.hostname) targetHost = parsed.hostname;
      if (parsed.port) targetPort = Number(parsed.port);
      // Strip embedded credentials before placing URI on the RTSP request line
      requestUri = `rtsp://${targetHost}:${targetPort}${parsed.pathname || '/'}${parsed.search || ''}`;
    } catch {
      return {
        reachable: false,
        protocol: 'RTSP',
        latencyMs: null,
        message: 'Invalid RTSP URL syntax',
        checkedAt,
      };
    }
  }

  try {
    let response = await sendRtspOptionsOnce(targetHost, targetPort, requestUri, 1, null, timeoutMs);

    if (response.statusCode === 401 && params.username && params.password) {
      const wwwAuth = response.headers['www-authenticate'] || '';
      let authHeader: string | null = null;
      if (/^digest/i.test(wwwAuth)) {
        authHeader = buildDigestHeader(wwwAuth, 'OPTIONS', requestUri, params.username, params.password);
      } else if (/^basic/i.test(wwwAuth)) {
        const token = Buffer.from(`${params.username}:${params.password}`, 'utf8').toString('base64');
        authHeader = `Basic ${token}`;
      }

      if (authHeader) {
        response = await sendRtspOptionsOnce(targetHost, targetPort, requestUri, 2, authHeader, timeoutMs);
      }
    }

    const serverHeader = response.headers['server'] ?? null;

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return {
        reachable: true,
        protocol: 'RTSP',
        latencyMs: response.latencyMs,
        statusCode: response.statusCode,
        serverHeader,
        requiresAuth: false,
        message: `RTSP endpoint responded ${response.statusCode} ${response.statusText}`.trim(),
        checkedAt,
      };
    }

    if (response.statusCode === 401) {
      return {
        reachable: false,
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
      protocol: 'RTSP',
      latencyMs: null,
      message: err instanceof Error ? err.message : String(err),
      checkedAt,
    };
  }
}
