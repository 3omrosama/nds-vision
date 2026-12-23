export type VendorId = 'generic-rtsp' | 'onvif' | 'hikvision' | 'tenda' | 'dahua';

export type DeviceStatus = 'online' | 'offline' | 'unknown' | 'connecting' | 'error';

export type StreamProfileType = 'main' | 'sub';

export type EventSeverity = 'info' | 'warning' | 'error' | 'critical';

export type EventCategory =
  | 'device_status'
  | 'connectivity'
  | 'device_config'
  | 'stream'
  | 'motion'
  | 'system';

export interface VendorCapabilities {
  discovery: boolean;
  deviceInfo: boolean;
  channelDiscovery: boolean;
  streamUrls: boolean;
  ptz: boolean;
  playback: boolean;
  events: boolean;
  audio: boolean;
  snapshots: boolean;
}

export interface VendorMetadata {
  id: VendorId;
  displayName: string;
  description: string;
  defaultHttpPort: number;
  defaultHttpsPort: number;
  defaultOnvifPort: number;
  defaultRtspPort: number;
  capabilities: VendorCapabilities;
  implementationPhase: string;
}

export interface CameraGroup {
  id: string;
  name: string;
  location: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface StreamConfig {
  id: string;
  channelId: string;
  profileType: StreamProfileType;
  rtspUrl: string;
  codec: string | null;
  resolution: string | null;
  fps: number | null;
  bitrateKbps: number | null;
  audioEnabled: boolean;
  updatedAt: string;
}

export interface CameraChannel {
  id: string;
  deviceId: string;
  channelNumber: number;
  name: string;
  enabled: boolean;
  ptzSupported: boolean;
  audioSupported: boolean;
  status: DeviceStatus;
  streams: StreamConfig[];
  createdAt: string;
  updatedAt: string;
}

export interface DeviceInfoSnapshot {
  manufacturer: string | null;
  model: string | null;
  firmwareVersion: string | null;
  serialNumber: string | null;
  hardwareId: string | null;
}

export interface DeviceRecord {
  id: string;
  name: string;
  vendor: VendorId;
  host: string;
  httpPort: number;
  httpsPort: number;
  onvifPort: number;
  rtspPort: number;
  useHttps: boolean;
  username: string;
  hasCredentials: boolean;
  manualRtspUrl: string | null;
  groupId: string | null;
  status: DeviceStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  deviceInfo: DeviceInfoSnapshot;
  capabilities: VendorCapabilities;
  channels: CameraChannel[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateDeviceInput {
  name: string;
  vendor: VendorId;
  host: string;
  httpPort: number;
  httpsPort: number;
  onvifPort: number;
  rtspPort: number;
  useHttps: boolean;
  username: string;
  password?: string;
  manualRtspUrl?: string | null;
  groupId?: string | null;
}

export interface UpdateDeviceInput {
  id: string;
  name?: string;
  vendor?: VendorId;
  host?: string;
  httpPort?: number;
  httpsPort?: number;
  onvifPort?: number;
  rtspPort?: number;
  useHttps?: boolean;
  username?: string;
  /** Undefined keeps existing password; empty string clears password; non-empty updates encrypted password */
  password?: string;
  manualRtspUrl?: string | null;
  groupId?: string | null;
}

export interface CreateGroupInput {
  name: string;
  location?: string;
  description?: string;
}

export interface UpdateGroupInput {
  id: string;
  name?: string;
  location?: string;
  description?: string;
}

export interface UpsertChannelInput {
  id?: string;
  deviceId: string;
  channelNumber: number;
  name: string;
  enabled: boolean;
  ptzSupported?: boolean;
  audioSupported?: boolean;
  mainStreamUrl?: string;
  subStreamUrl?: string;
}

export type ConnectivityProbeType =
  | 'tcp_only'
  | 'rtsp_unauthenticated'
  | 'rtsp_authenticated'
  | 'failed';

export interface ConnectivityTestResult {
  deviceId?: string;
  reachable: boolean;
  authenticated: boolean;
  probeType: ConnectivityProbeType;
  protocol: string;
  latencyMs: number | null;
  statusCode?: number;
  serverHeader?: string | null;
  requiresAuth?: boolean;
  message: string;
  checkedAt: string;
}

export interface VmsEventRecord {
  id: string;
  deviceId: string | null;
  channelId: string | null;
  category: EventCategory;
  severity: EventSeverity;
  title: string;
  message: string;
  metadataJson: string | null;
  acknowledged: boolean;
  createdAt: string;
}

export interface RecordingRecord {
  id: string;
  deviceId: string;
  channelId: string;
  source: 'local' | 'device';
  filePath: string | null;
  startTime: string;
  endTime: string | null;
  sizeBytes: number | null;
  codec: string | null;
  createdAt: string;
}

export interface AppSettings {
  maxConcurrentStreams: number;
  reconnectIntervalSec: number;
  connectionTimeoutMs: number;
  defaultStreamProfile: StreamProfileType;
  recordingsDir: string;
  snapshotsDir: string;
  desktopNotifications: boolean;
  demoMode: boolean;
}

export interface DashboardSummary {
  totalDevices: number;
  onlineDevices: number;
  offlineDevices: number;
  unknownDevices: number;
  totalChannels: number;
  activeStreams: number;
  totalGroups: number;
  unacknowledgedEvents: number;
  recentEvents: VmsEventRecord[];
  encryptionStatus: {
    osEncryptionAvailable: boolean;
    method: string;
  };
}

export interface IpcResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface NdsVisionApi {
  app: {
    getVersion: () => Promise<IpcResult<{ version: string; platform: string; electron: string }>>;
    getDashboardSummary: () => Promise<IpcResult<DashboardSummary>>;
  };
  vendors: {
    list: () => Promise<IpcResult<VendorMetadata[]>>;
  };
  devices: {
    list: () => Promise<IpcResult<DeviceRecord[]>>;
    get: (id: string) => Promise<IpcResult<DeviceRecord | null>>;
    create: (input: CreateDeviceInput) => Promise<IpcResult<DeviceRecord>>;
    update: (input: UpdateDeviceInput) => Promise<IpcResult<DeviceRecord>>;
    delete: (id: string) => Promise<IpcResult<{ deleted: boolean }>>;
    testConnection: (id: string) => Promise<IpcResult<ConnectivityTestResult>>;
    testDraftConnection: (input: CreateDeviceInput) => Promise<IpcResult<ConnectivityTestResult>>;
    upsertChannel: (input: UpsertChannelInput) => Promise<IpcResult<CameraChannel>>;
    deleteChannel: (channelId: string) => Promise<IpcResult<{ deleted: boolean }>>;
  };
  groups: {
    list: () => Promise<IpcResult<CameraGroup[]>>;
    create: (input: CreateGroupInput) => Promise<IpcResult<CameraGroup>>;
    update: (input: UpdateGroupInput) => Promise<IpcResult<CameraGroup>>;
    delete: (id: string) => Promise<IpcResult<{ deleted: boolean }>>;
  };
  events: {
    list: (limit?: number) => Promise<IpcResult<VmsEventRecord[]>>;
    acknowledge: (id: string) => Promise<IpcResult<{ acknowledged: boolean }>>;
  };
  recordings: {
    list: () => Promise<IpcResult<RecordingRecord[]>>;
  };
  settings: {
    get: () => Promise<IpcResult<AppSettings>>;
    update: (partial: Partial<AppSettings>) => Promise<IpcResult<AppSettings>>;
  };
}
