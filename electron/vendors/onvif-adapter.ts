import type { ConnectivityTestResult, DeviceInfoSnapshot, VendorCapabilities } from '../../shared/contracts';
import { probeRtspEndpoint, probeTcpPort } from './network-probe';
import {
  createBaseCapabilities,
  type AdapterDeviceContext,
  type DiscoveredChannelInfo,
  type IVendorAdapter,
} from './types';

/**
 * ONVIF Vendor Adapter.
 * Phase 1: Performs real TCP port reachability check ONLY (plus optional manual RTSP probe).
 * Does NOT perform ONVIF SOAP authentication, WS-Discovery, or profile sync (planned for Phase 2).
 */
export class OnvifAdapter implements IVendorAdapter {
  readonly metadata = {
    id: 'onvif' as const,
    displayName: 'ONVIF Standard',
    description:
      'Standards-based ONVIF adapter (Profile S/T/G). Phase 1 verifies TCP port reachability only; ONVIF WS-Discovery, SOAP auth, and channel sync are planned for Phase 2.',
    defaultHttpPort: 80,
    defaultHttpsPort: 443,
    defaultOnvifPort: 80,
    defaultRtspPort: 554,
    implementationPhase: 'Phase 1: TCP Probe Only | Planned: Phase 2 (ONVIF Discovery & SOAP Auth)',
    capabilities: createBaseCapabilities(),
  };

  async testConnection(ctx: AdapterDeviceContext): Promise<ConnectivityTestResult> {
    const checkedAt = new Date().toISOString();
    const port = ctx.onvifPort || (ctx.useHttps ? ctx.httpsPort : ctx.httpPort);
    const tcp = await probeTcpPort(ctx.host, port, ctx.timeoutMs ?? 4000);

    if (!tcp.reachable) {
      return {
        reachable: false,
        authenticated: false,
        probeType: 'failed',
        protocol: 'TCP',
        latencyMs: null,
        message: tcp.error || `TCP port ${port} unreachable on ${ctx.host}`,
        checkedAt,
      };
    }

    if (ctx.manualRtspUrl) {
      const rtsp = await probeRtspEndpoint({
        host: ctx.host,
        port: ctx.rtspPort,
        rtspUrl: ctx.manualRtspUrl,
        username: ctx.username,
        password: ctx.password,
        timeoutMs: ctx.timeoutMs,
      });
      return {
        ...rtsp,
        message: `TCP port ${port} reachable (${tcp.latencyMs}ms); ${rtsp.message}. ONVIF SOAP authentication is planned for Phase 2.`,
      };
    }

    return {
      reachable: true,
      authenticated: false,
      probeType: 'tcp_only',
      protocol: 'TCP',
      latencyMs: tcp.latencyMs,
      message: `TCP port ${port} is reachable (${tcp.latencyMs}ms). ONVIF SOAP authentication and capability discovery are planned for Phase 2 and were NOT verified.`,
      checkedAt,
    };
  }

  async detectCapabilities(_ctx: AdapterDeviceContext): Promise<VendorCapabilities> {
    return { ...this.metadata.capabilities };
  }

  async getDeviceInfo(_ctx: AdapterDeviceContext): Promise<DeviceInfoSnapshot> {
    return {
      manufacturer: null,
      model: null,
      firmwareVersion: null,
      serialNumber: null,
      hardwareId: null,
    };
  }

  async discoverChannels(_ctx: AdapterDeviceContext): Promise<DiscoveredChannelInfo[]> {
    return [];
  }
}
