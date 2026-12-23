import crypto from 'node:crypto';
import net from 'node:net';

export interface MockRtspOptions {
  requireDigestAuth?: {
    username: string;
    password: string;
    realm?: string;
  };
  serverHeader?: string;
}

function md5(value: string): string {
  return crypto.createHash('md5').update(value).digest('hex');
}

export class MockRtspServer {
  private server: net.Server | null = null;
  private readonly options: MockRtspOptions;
  private readonly nonce = 'nds-test-nonce-987654';
  port = 0;

  constructor(options: MockRtspOptions = {}) {
    this.options = options;
  }

  async start(): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = net.createServer((socket) => {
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

          if (this.options.requireDigestAuth) {
            const { username, password, realm = 'NDSMock' } = this.options.requireDigestAuth;
            const auth = headers['authorization'] || '';
            const expectedHa1 = md5(`${username}:${realm}:${password}`);
            const expectedHa2 = md5(`${method}:${uri}`);
            const expectedResp = md5(`${expectedHa1}:${this.nonce}:${expectedHa2}`);

            if (!auth.includes(`response="${expectedResp}"`)) {
              socket.write(
                [
                  'RTSP/1.0 401 Unauthorized',
                  `CSeq: ${cseq}`,
                  `Server: ${serverHdr}`,
                  `WWW-Authenticate: Digest realm="${realm}", nonce="${this.nonce}"`,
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
    if (!this.server) return;
    await new Promise<void>((resolve) => {
      this.server!.close(() => resolve());
    });
    this.server = null;
  }
}
