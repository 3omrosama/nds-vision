import type { ConnectivityTestResult, DeviceInfoSnapshot, VendorCapabilities } from '../../shared/contracts';
import { probeRtspEndpoint } from './network-probe';
import {
  createBaseCapabilities,
  type AdapterDeviceContext,
  type DiscoveredChannelInfo,
  type IVendorAdapter,
} from './types';

export class GenericRtspAdapter implements IVendorAdapter {
  readonly metadata = {
    id: 'generic-rtsp' as const,
    displayName: 'Generic RTSP',
    description:
      'Direct RTSP streaming adapter for IP cameras, DVRs, and NVRs without ONVIF or vendor APIs.',
    defaultHttpPort: 80,
    defaultHttpsPort: 443,
    defaultOnvifPort: 80,
    defaultRtspPort: 554,
    implementationPhase: 'Phase 1 (Connectivity & Manual RTSP) / Phase 3 (Live Streaming)',
    capabilities: createBaseCapabilities({
      streamUrls: true,
    }),
  };

  async testConnection(ctx: AdapterDeviceContext): Promise<ConnectivityTestResult> {
    return probeRtspEndpoint({
      host: ctx.host,
      port: ctx.rtspPort,
      rtspUrl: ctx.manualRtspUrl,
      username: ctx.username,
      password: ctx.password,
      timeoutMs: ctx.timeoutMs,
    });
  }

  async detectCapabilities(_ctx: AdapterDeviceContext): Promise<VendorCapabilities> {
    return { ...this.metadata.capabilities };
  }

  async getDeviceInfo(ctx: AdapterDeviceContext): Promise<DeviceInfoSnapshot> {
    const probe = await this.testConnection(ctx);
    return {
      manufacturer: probe.serverHeader ? probe.serverHeader : null,
      model: null,
      firmwareVersion: null,
      serialNumber: null,
      hardwareId: null,
    };
  }

  async discoverChannels(ctx: AdapterDeviceContext): Promise<DiscoveredChannelInfo[]> {
    if (!ctx.manualRtspUrl) {
      return [];
    }
    return [
      {
        channelNumber: 1,
        name: `${ctx.name} - Channel 1`,
        ptzSupported: false,
        audioSupported: false,
        mainStreamUrl: ctx.manualRtspUrl,
      },
    ];
  }
}
