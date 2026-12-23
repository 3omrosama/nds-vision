import crypto from 'node:crypto';
import net from 'node:net';

export interface MockRtspOptions {
  requireBasicAuth?: {
    username: string;
    password: string;
    realm?: string;
  };
  requireDigestAuth?: {
    username: string;
    password: string;
    realm?: string;
    qop?: 'auth' | null;
    opaque?: string;
    algorithm?: 'MD5' | 'SHA-256';
  };
  /** Custom raw WWW-Authenticate header(s) returned on 401 (e.g. malformed or unsupported tests) */
  customChallengeHeaders?: string[];
  /** If true, accepts TCP connection and intentionally never replies (for timeout testing) */
  hangWithoutResponse?: boolean;
  serverHeader?: string;
}

function hashValue(alg: 'MD5' | 'SHA-256', value: string): string {
  return crypto
    .createHash(alg === 'SHA-256' ? 'sha256' : 'md5')
    .update(value, 'utf8')
    .digest('hex');
}

function extractDigestField(authHeader: string, field: string): string | null {
  const quoted = new RegExp(`${field}="([^"]*)"`, 'i').exec(authHeader);
  if (quoted) return quoted[1];
  const unquoted = new RegExp(`${field}=([^,\\s]+)`, 'i').exec(authHeader);
  return unquoted ? unquoted[1] : null;
}

export class MockRtspServer {
  private server: net.Server | null = null;
  private readonly openSockets = new Set<net.Socket>();
  private readonly options: MockRtspOptions;
  private readonly nonce = 'nds-test-nonce-987654';
  lastAuthorizationHeader: string | null = null;
  port = 0;

  constructor(options: MockRtspOptions = {}) {
    this.options = options;
  }

  async start(): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = net.createServer((socket) => {
        this.openSockets.add(socket);
        socket.on('close', () => this.openSockets.delete(socket));

        if (this.options.hangWithoutResponse) {
          return;
        }

        let buffer = '';
        socket.on('data', (chunk) => {
          buffer += chunk.toString('utf8');
          const endIdx = buffer.indexOf('\r\n\r\n');
          if (endIdx === -1) return;

          const req = buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 4);

          const lines = req.split('\r\n');
          const [method = 'OPTIONS', uri = '*'] = (lines[0] || '').split(' ');
          const headers: Record<string, string> = {};
          for (const line of lines.slice(1)) {
            const idx = line.indexOf(':');
            if (idx > 0) {
              headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
            }
          }

          const cseq = headers['cseq'] || '1';
          const serverHdr = this.options.serverHeader ?? 'NDS-Mock-NVR/1.0';
          const auth = headers['authorization'] || '';
          if (auth) {
            this.lastAuthorizationHeader = auth;
          }

          if (this.options.customChallengeHeaders) {
            const responseLines = [
              'RTSP/1.0 401 Unauthorized',
              `CSeq: ${cseq}`,
              `Server: ${serverHdr}`,
              ...this.options.customChallengeHeaders.map((h) => `WWW-Authenticate: ${h}`),
              '',
              '',
            ];
            socket.write(responseLines.join('\r\n'));
            return;
          }

          if (this.options.requireBasicAuth) {
            const { username, password, realm = 'NDSBasic' } = this.options.requireBasicAuth;
            const expected = `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
            if (auth !== expected) {
              socket.write(
                [
                  'RTSP/1.0 401 Unauthorized',
                  `CSeq: ${cseq}`,
                  `Server: ${serverHdr}`,
                  `WWW-Authenticate: Basic realm="${realm}"`,
                  '',
                  '',
                ].join('\r\n')
              );
              return;
            }
          }

          if (this.options.requireDigestAuth) {
            const {
              username,
              password,
              realm = 'NDSMock',
              qop = null,
              opaque,
              algorithm = 'MD5',
            } = this.options.requireDigestAuth;

            let valid = false;
            if (/^digest\s+/i.test(auth)) {
              const ha1 = hashValue(algorithm, `${username}:${realm}:${password}`);
              const ha2 = hashValue(algorithm, `${method}:${uri}`);
              const clientResp = extractDigestField(auth, 'response');
              const clientOpaque = extractDigestField(auth, 'opaque');

              const opaqueOk = opaque === undefined || clientOpaque === opaque;

              if (qop === 'auth') {
                const nc = extractDigestField(auth, 'nc');
                const cnonce = extractDigestField(auth, 'cnonce');
                const clientQop = extractDigestField(auth, 'qop');
                if (nc && cnonce && clientQop === 'auth' && opaqueOk) {
                  const expectedResp = hashValue(
                    algorithm,
                    `${ha1}:${this.nonce}:${nc}:${cnonce}:auth:${ha2}`
                  );
                  valid = clientResp === expectedResp;
                }
              } else if (opaqueOk) {
                const expectedResp = hashValue(algorithm, `${ha1}:${this.nonce}:${ha2}`);
                valid = clientResp === expectedResp;
              }
            }

            if (!valid) {
              const parts = [`realm="${realm}"`, `nonce="${this.nonce}"`, `algorithm=${algorithm}`];
              if (qop === 'auth') parts.push('qop="auth"');
              if (opaque) parts.push(`opaque="${opaque}"`);

              socket.write(
                [
                  'RTSP/1.0 401 Unauthorized',
                  `CSeq: ${cseq}`,
                  `Server: ${serverHdr}`,
                  `WWW-Authenticate: Digest ${parts.join(', ')}`,
                  '',
                  '',
                ].join('\r\n')
              );
              return;
            }
          }

          socket.write(
            [
              'RTSP/1.0 200 OK',
              `CSeq: ${cseq}`,
              `Server: ${serverHdr}`,
              'Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN',
              '',
              '',
            ].join('\r\n')
          );
        });
      });

      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
          this.server = srv;
          resolve(this.port);
        } else {
          reject(new Error('Failed to bind mock RTSP server'));
        }
      });
    });
  }

  async stop(): Promise<void> {
    for (const sock of this.openSockets) {
      sock.destroy();
    }
    this.openSockets.clear();
    if (!this.server) return;
    await new Promise<void>((resolve) => {
      this.server!.close(() => resolve());
    });
    this.server = null;
  }
}
