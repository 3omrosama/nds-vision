import type {
  ConnectivityTestResult,
  DeviceInfoSnapshot,
  VendorCapabilities,
  VendorId,
  VendorMetadata,
} from '../../shared/contracts';

export interface AdapterDeviceContext {
  deviceId?: string;
  name: string;
  vendor: VendorId;
  host: string;
  httpPort: number;
  httpsPort: number;
  onvifPort: number;
  rtspPort: number;
  useHttps: boolean;
  username: string;
  password: string | null;
  manualRtspUrl?: string | null;
  timeoutMs?: number;
}

export interface DiscoveredChannelInfo {
  channelNumber: number;
  name: string;
  ptzSupported: boolean;
  audioSupported: boolean;
  mainStreamUrl?: string;
  subStreamUrl?: string;
}

export interface IVendorAdapter {
  readonly metadata: VendorMetadata;

  /**
   * Performs a real network connectivity test against the device.
   * Must never return reachable=true without a real network response.
   */
  testConnection(ctx: AdapterDeviceContext): Promise<ConnectivityTestResult>;

  /**
   * Detects capabilities dynamically for a specific device.
   */
  detectCapabilities(ctx: AdapterDeviceContext): Promise<VendorCapabilities>;

  /**
   * Retrieves hardware/firmware metadata where supported by the adapter.
   */
  getDeviceInfo(ctx: AdapterDeviceContext): Promise<DeviceInfoSnapshot>;

  /**
   * Discovers camera channels where supported (ONVIF / ISAPI).
   * Adapters without discovery return an empty list or configured manual channels.
   */
  discoverChannels(ctx: AdapterDeviceContext): Promise<DiscoveredChannelInfo[]>;
}

export function createBaseCapabilities(
  overrides: Partial<VendorCapabilities> = {}
): VendorCapabilities {
  return {
    discovery: false,
    deviceInfo: false,
    channelDiscovery: false,
    streamUrls: false,
    ptz: false,
    playback: false,
    events: false,
    audio: false,
    snapshots: false,
    ...overrides,
  };
}
