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
 * Phase 1: Performs real TCP reachability check on the configured ONVIF port (and optional manual RTSP probe).
 * Phase 2: Adds WS-Discovery, WS-Security SOAP authentication, GetDeviceInformation, GetProfiles, GetStreamUri.
 */
export class OnvifAdapter implements IVendorAdapter {
  readonly metadata = {
    id: 'onvif' as const,
    displayName: 'ONVIF Standard',
    description:
      'Standards-based ONVIF adapter (Profile S/T/G). Phase 1 supports TCP reachability; full ONVIF discovery & profile sync arrives in Phase 2.',
    defaultHttpPort: 80,
    defaultHttpsPort: 443,
    defaultOnvifPort: 80,
    defaultRtspPort: 554,
    implementationPhase: 'Phase 1 (TCP Probe) -> Phase 2 (Full ONVIF Discovery & Profiles)',
    capabilities: createBaseCapabilities({
      streamUrls: false,
    }),
  };

  async testConnection(ctx: AdapterDeviceContext): Promise<ConnectivityTestResult> {
    const checkedAt = new Date().toISOString();
    const port = ctx.onvifPort || (ctx.useHttps ? ctx.httpsPort : ctx.httpPort);
    const tcp = await probeTcpPort(ctx.host, port, ctx.timeoutMs ?? 4000);

    if (!tcp.reachable) {
      return {
        reachable: false,
        protocol: 'ONVIF/TCP',
        latencyMs: null,
        message: tcp.error || `ONVIF port ${port} unreachable on ${ctx.host}`,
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
        message: `ONVIF TCP port ${port} reachable (${tcp.latencyMs}ms); ${rtsp.message}`,
      };
    }

    return {
      reachable: true,
      protocol: 'ONVIF/TCP',
      latencyMs: tcp.latencyMs,
      message: `ONVIF endpoint ${ctx.host}:${port} TCP reachable (${tcp.latencyMs}ms). SOAP authentication & profile discovery will activate in Phase 2.`,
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
