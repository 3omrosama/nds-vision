import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDigestAuthorizationHeader,
  parseAuthenticateChallenges,
  probeRtspEndpoint,
} from '../electron/vendors/network-probe';
import { MockRtspServer } from './mocks/mock-rtsp-server';

describe('RTSP Authentication & Network Probe Hardening', () => {
  const servers: MockRtspServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.stop();
    }
  });

  it('succeeds against an unauthenticated RTSP server (no authentication)', async () => {
    const srv = new MockRtspServer({ serverHeader: 'OpenRTSP-Mock/1.0' });
    servers.push(srv);
    const port = await srv.start();

    const res = await probeRtspEndpoint({
      host: '127.0.0.1',
      port,
      rtspUrl: `rtsp://127.0.0.1:${port}/live`,
      timeoutMs: 3000,
    });

    expect(res.reachable).toBe(true);
    expect(res.authenticated).toBe(false);
    expect(res.probeType).toBe('rtsp_unauthenticated');
    expect(res.statusCode).toBe(200);
    expect(res.serverHeader).toBe('OpenRTSP-Mock/1.0');
  });

  it('authenticates via RTSP Basic authentication and rejects invalid credentials', async () => {
    const srv = new MockRtspServer({
      requireBasicAuth: { username: 'operator', password: 'BasicSecret!42' },
    });
    servers.push(srv);
    const port = await srv.start();

    const bad = await probeRtspEndpoint({
      host: '127.0.0.1',
      port,
      username: 'operator',
      password: 'WrongPassword',
      timeoutMs: 3000,
    });
    expect(bad.reachable).toBe(false);
    expect(bad.authenticated).toBe(false);
    expect(bad.statusCode).toBe(401);
    expect(JSON.stringify(bad)).not.toContain('WrongPassword');

    const ok = await probeRtspEndpoint({
      host: '127.0.0.1',
      port,
      username: 'operator',
      password: 'BasicSecret!42',
      timeoutMs: 3000,
    });
    expect(ok.reachable).toBe(true);
    expect(ok.authenticated).toBe(true);
    expect(ok.probeType).toBe('rtsp_authenticated');
    expect(ok.statusCode).toBe(200);
  });

  it('authenticates via RTSP Digest with qop="auth", opaque, and MD5 / SHA-256 algorithms', async () => {
    for (const algorithm of ['MD5', 'SHA-256'] as const) {
      const srv = new MockRtspServer({
        requireDigestAuth: {
          username: 'admin',
          password: 'DigestPassword#2026',
          realm: 'NDS Vision, Lab',
          qop: 'auth',
          opaque: 'opaque-token-xyz',
          algorithm,
        },
      });
      servers.push(srv);
      const port = await srv.start();

      const ok = await probeRtspEndpoint({
        host: '127.0.0.1',
        port,
        rtspUrl: `rtsp://127.0.0.1:${port}/Streaming/Channels/101`,
        username: 'admin',
        password: 'DigestPassword#2026',
        timeoutMs: 3000,
      });

      expect(ok.reachable).toBe(true);
      expect(ok.authenticated).toBe(true);
      expect(ok.probeType).toBe('rtsp_authenticated');
      expect(ok.statusCode).toBe(200);
      expect(srv.lastAuthorizationHeader).toContain('qop=auth');
      expect(srv.lastAuthorizationHeader).toContain('opaque="opaque-token-xyz"');
      expect(srv.lastAuthorizationHeader).toContain(`algorithm=${algorithm}`);
      expect(JSON.stringify(ok)).not.toContain('DigestPassword#2026');
    }
  });

  it('rejects invalid credentials cleanly without leaking password', async () => {
    const srv = new MockRtspServer({
      requireDigestAuth: {
        username: 'admin',
        password: 'RealPassword',
        qop: 'auth',
      },
    });
    servers.push(srv);
    const port = await srv.start();

    const secretAttempt = 'AttemptedSecret999!';
    const res = await probeRtspEndpoint({
      host: '127.0.0.1',
      port,
      username: 'admin',
      password: secretAttempt,
      timeoutMs: 3000,
    });

    expect(res.reachable).toBe(false);
    expect(res.authenticated).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.requiresAuth).toBe(true);
    expect(JSON.stringify(res)).not.toContain(secretAttempt);
  });

  it('handles unsupported Digest algorithm and unsupported qop challenges safely', async () => {
    const srvAlg = new MockRtspServer({
      customChallengeHeaders: [
        'Digest realm="Test", nonce="abc123", algorithm=SHA-512-256, qop="auth"',
      ],
    });
    servers.push(srvAlg);
    const portAlg = await srvAlg.start();

    const resAlg = await probeRtspEndpoint({
      host: '127.0.0.1',
      port: portAlg,
      username: 'admin',
      password: 'pwd',
      timeoutMs: 3000,
    });

    expect(resAlg.reachable).toBe(false);
    expect(resAlg.authenticated).toBe(false);
    expect(resAlg.message).toMatch(/unsupported rtsp digest challenge algorithm/i);

    const srvQop = new MockRtspServer({
      customChallengeHeaders: ['Digest realm="Test", nonce="abc123", qop="auth-int"'],
    });
    servers.push(srvQop);
    const portQop = await srvQop.start();

    const resQop = await probeRtspEndpoint({
      host: '127.0.0.1',
      port: portQop,
      username: 'admin',
      password: 'pwd',
      timeoutMs: 3000,
    });

    expect(resQop.reachable).toBe(false);
    expect(resQop.message).toMatch(/unsupported rtsp digest qop/i);

    const srvScheme = new MockRtspServer({
      customChallengeHeaders: ['Negotiate token="xyz"'],
    });
    servers.push(srvScheme);
    const portScheme = await srvScheme.start();

    const resScheme = await probeRtspEndpoint({
      host: '127.0.0.1',
      port: portScheme,
      username: 'admin',
      password: 'pwd',
      timeoutMs: 3000,
    });
    expect(resScheme.reachable).toBe(false);
    expect(resScheme.message).toMatch(/unsupported rtsp authentication scheme/i);
  });

  it('handles malformed WWW-Authenticate challenges safely', async () => {
    // Missing nonce
    const srvMissingNonce = new MockRtspServer({
      customChallengeHeaders: ['Digest realm="OnlyRealmNoNonce"'],
    });
    servers.push(srvMissingNonce);
    const port1 = await srvMissingNonce.start();

    const res1 = await probeRtspEndpoint({
      host: '127.0.0.1',
      port: port1,
      username: 'admin',
      password: 'pwd',
      timeoutMs: 3000,
    });
    expect(res1.reachable).toBe(false);
    expect(res1.message).toMatch(/malformed rtsp digest challenge/i);

    // Unclosed quote / broken syntax
    const srvBroken = new MockRtspServer({
      customChallengeHeaders: ['Digest realm="UnclosedQuote, nonce=123'],
    });
    servers.push(srvBroken);
    const port2 = await srvBroken.start();

    const res2 = await probeRtspEndpoint({
      host: '127.0.0.1',
      port: port2,
      username: 'admin',
      password: 'pwd',
      timeoutMs: 3000,
    });
    expect(res2.reachable).toBe(false);
    expect(res2.message).toMatch(/malformed/i);

    // Direct parser unit verification
    const parsed = parseAuthenticateChallenges(['Digest realm="A, B", nonce="xyz", qop="auth,auth-int"']);
    expect(parsed.malformed).toBe(false);
    expect(parsed.challenges[0].params.realm).toBe('A, B');
    const built = buildDigestAuthorizationHeader({
      challenge: parsed.challenges[0].params,
      method: 'OPTIONS',
      uri: 'rtsp://127.0.0.1:554/',
      username: 'u',
      password: 'p',
    });
    expect(built.ok).toBe(true);
  });

  it('enforces socket timeout and cleans up cleanly against a hanging RTSP server', async () => {
    const hangingSrv = new MockRtspServer({ hangWithoutResponse: true });
    servers.push(hangingSrv);
    const port = await hangingSrv.start();

    const started = Date.now();
    const res = await probeRtspEndpoint({
      host: '127.0.0.1',
      port,
      timeoutMs: 350,
    });
    const elapsed = Date.now() - started;

    expect(res.reachable).toBe(false);
    expect(res.authenticated).toBe(false);
    expect(res.probeType).toBe('failed');
    expect(res.message).toMatch(/timed out/i);
    expect(elapsed).toBeGreaterThanOrEqual(300);
    expect(elapsed).toBeLessThan(3000);
  });
});
