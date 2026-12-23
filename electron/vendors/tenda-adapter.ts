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
 * Phase 1: Real TCP port reachability verification ONLY (no Tenda/ONVIF authentication).
 * Planned: Phase 4 (vendor-specific capability probing and profile handling).
 */
export class TendaAdapter implements IVendorAdapter {
  readonly metadata = {
    id: 'tenda' as const,
    displayName: 'Tenda',
    description:
      'Tenda NVR & security camera adapter. Phase 1 verifies TCP port reachability only; vendor authentication and profile probing are planned for Phase 4.',
    defaultHttpPort: 80,
    defaultHttpsPort: 443,
    defaultOnvifPort: 8000,
    defaultRtspPort: 554,
    implementationPhase: 'Phase 1: TCP Probe Only | Planned: Phase 4 (Tenda Integration)',
    capabilities: createBaseCapabilities(),
  };

  async testConnection(ctx: AdapterDeviceContext): Promise<ConnectivityTestResult> {
    const checkedAt = new Date().toISOString();
    const port = ctx.useHttps ? ctx.httpsPort : ctx.httpPort;
    const tcp = await probeTcpPort(ctx.host, port, ctx.timeoutMs ?? 4000);

    if (!tcp.reachable) {
      return {
        reachable: false,
        authenticated: false,
        probeType: 'failed',
        protocol: 'TCP',
        latencyMs: null,
        message: tcp.error || `TCP port ${port} unreachable at ${ctx.host}`,
        checkedAt,
      };
    }

    return {
      reachable: true,
      authenticated: false,
      probeType: 'tcp_only',
      protocol: 'TCP',
      latencyMs: tcp.latencyMs,
      message: `TCP port ${port} is reachable (${tcp.latencyMs}ms). Tenda vendor authentication and capability probing are planned for Phase 4 and were NOT verified.`,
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
