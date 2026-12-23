import type { ConnectivityTestResult, DeviceInfoSnapshot, VendorCapabilities } from '../../shared/contracts';
import { probeTcpPort } from './network-probe';
import {
  createBaseCapabilities,
  type AdapterDeviceContext,
  type DiscoveredChannelInfo,
  type IVendorAdapter,
} from './types';

/**
 * Hikvision Vendor Adapter (ISAPI + RTSP).
 * Phase 1: Real TCP reachability verification on configured HTTP/HTTPS/RTSP ports.
 * Phase 4: Full Hikvision ISAPI Digest auth, deviceInfo, channel enumeration, stream URLs.
 * Phase 5: ISAPI PTZ, playback search/export, alertStream events.
 */
export class HikvisionAdapter implements IVendorAdapter {
  readonly metadata = {
    id: 'hikvision' as const,
    displayName: 'Hikvision',
    description:
      'Hikvision DVR/NVR & IP camera adapter (ISAPI). Phase 1 verifies TCP connectivity; full ISAPI integration arrives in Phase 4.',
    defaultHttpPort: 80,
    defaultHttpsPort: 443,
    defaultOnvifPort: 80,
    defaultRtspPort: 554,
    implementationPhase: 'Phase 1 (TCP Probe) -> Phase 4 (ISAPI Integration)',
    capabilities: createBaseCapabilities(),
  };

  async testConnection(ctx: AdapterDeviceContext): Promise<ConnectivityTestResult> {
    const checkedAt = new Date().toISOString();
    const port = ctx.useHttps ? ctx.httpsPort : ctx.httpPort;
    const tcp = await probeTcpPort(ctx.host, port, ctx.timeoutMs ?? 4000);

    if (!tcp.reachable) {
      return {
        reachable: false,
        protocol: ctx.useHttps ? 'HTTPS/TCP' : 'HTTP/TCP',
        latencyMs: null,
        message: tcp.error || `Hikvision device unreachable at ${ctx.host}:${port}`,
        checkedAt,
      };
    }

    return {
      reachable: true,
      protocol: ctx.useHttps ? 'HTTPS/TCP' : 'HTTP/TCP',
      latencyMs: tcp.latencyMs,
      message: `Hikvision port ${port} TCP reachable (${tcp.latencyMs}ms). Full ISAPI authentication arrives in Phase 4.`,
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
