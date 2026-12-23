import type { ConnectivityTestResult, DeviceInfoSnapshot, VendorCapabilities } from '../../shared/contracts';
import { probeTcpPort } from './network-probe';
import {
  createBaseCapabilities,
  type AdapterDeviceContext,
  type DiscoveredChannelInfo,
  type IVendorAdapter,
} from './types';

/**
 * Tenda Vendor Adapter.
 * Phase 1: Real TCP reachability verification on configured device ports.
 * Phase 4: Vendor-specific capability probing and Tenda RTSP/ONVIF profile handling.
 */
export class TendaAdapter implements IVendorAdapter {
  readonly metadata = {
    id: 'tenda' as const,
    displayName: 'Tenda',
    description:
      'Tenda NVR & security camera adapter. Phase 1 verifies TCP connectivity; full vendor integration arrives in Phase 4.',
    defaultHttpPort: 80,
    defaultHttpsPort: 443,
    defaultOnvifPort: 8000,
    defaultRtspPort: 554,
    implementationPhase: 'Phase 1 (TCP Probe) -> Phase 4 (Tenda Integration)',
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
        message: tcp.error || `Tenda device unreachable at ${ctx.host}:${port}`,
        checkedAt,
      };
    }

    return {
      reachable: true,
      protocol: ctx.useHttps ? 'HTTPS/TCP' : 'HTTP/TCP',
      latencyMs: tcp.latencyMs,
      message: `Tenda port ${port} TCP reachable (${tcp.latencyMs}ms). Full vendor profile probing arrives in Phase 4.`,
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
