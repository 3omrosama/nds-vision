import { create } from 'zustand';
import type {
  AppSettings,
  CameraGroup,
  ConnectivityTestResult,
  CreateDeviceInput,
  CreateGroupInput,
  DashboardSummary,
  DeviceRecord,
  RecordingRecord,
  UpdateDeviceInput,
  UpdateGroupInput,
  UpsertChannelInput,
  VendorMetadata,
  VmsEventRecord,
} from '@shared/contracts';
import type { NavSection } from '@/types/vms';

interface VmsState {
  activeSection: NavSection;
  initialized: boolean;
  loading: boolean;
  error: string | null;
  appVersion: { version: string; platform: string; electron: string } | null;

  vendors: VendorMetadata[];
  devices: DeviceRecord[];
  groups: CameraGroup[];
  events: VmsEventRecord[];
  recordings: RecordingRecord[];
  settings: AppSettings | null;
  summary: DashboardSummary | null;

  testingDeviceIds: Record<string, boolean>;

  setActiveSection: (section: NavSection) => void;
  clearError: () => void;
  bootstrap: () => Promise<void>;
  refreshAll: () => Promise<void>;

  createDevice: (input: CreateDeviceInput) => Promise<DeviceRecord>;
  updateDevice: (input: UpdateDeviceInput) => Promise<DeviceRecord>;
  deleteDevice: (id: string) => Promise<void>;
  testDeviceConnection: (id: string) => Promise<ConnectivityTestResult>;
  testDraftConnection: (input: CreateDeviceInput) => Promise<ConnectivityTestResult>;
  upsertChannel: (input: UpsertChannelInput) => Promise<void>;
  deleteChannel: (channelId: string) => Promise<void>;

  createGroup: (input: CreateGroupInput) => Promise<CameraGroup>;
  updateGroup: (input: UpdateGroupInput) => Promise<CameraGroup>;
  deleteGroup: (id: string) => Promise<void>;

  acknowledgeEvent: (id: string) => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
}

function getApi() {
  if (!window.ndsVision) {
    throw new Error(
      'NDS Vision Electron bridge is unavailable. Launch the application via Electron rather than an external browser.'
    );
  }
  return window.ndsVision;
}

function unwrap<T>(res: { ok: boolean; data?: T; error?: string }): T {
  if (!res.ok) {
    throw new Error(res.error || 'IPC operation failed');
  }
  return res.data as T;
}

export const useVmsStore = create<VmsState>((set, get) => ({
  activeSection: 'dashboard',
  initialized: false,
  loading: false,
  error: null,
  appVersion: null,

  vendors: [],
  devices: [],
  groups: [],
  events: [],
  recordings: [],
  settings: null,
  summary: null,
  testingDeviceIds: {},

  setActiveSection: (section) => set({ activeSection: section }),
  clearError: () => set({ error: null }),

  bootstrap: async () => {
    set({ loading: true, error: null });
    try {
      const api = getApi();
      const [verRes, vendorsRes, devicesRes, groupsRes, eventsRes, recRes, settingsRes, sumRes] =
        await Promise.all([
          api.app.getVersion(),
          api.vendors.list(),
          api.devices.list(),
          api.groups.list(),
          api.events.list(100),
          api.recordings.list(),
          api.settings.get(),
          api.app.getDashboardSummary(),
        ]);

      set({
        appVersion: unwrap(verRes),
        vendors: unwrap(vendorsRes),
        devices: unwrap(devicesRes),
        groups: unwrap(groupsRes),
        events: unwrap(eventsRes),
        recordings: unwrap(recRes),
        settings: unwrap(settingsRes),
        summary: unwrap(sumRes),
        initialized: true,
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        initialized: true,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  refreshAll: async () => {
    try {
      const api = getApi();
      const [devicesRes, groupsRes, eventsRes, recRes, settingsRes, sumRes] = await Promise.all([
        api.devices.list(),
        api.groups.list(),
        api.events.list(100),
        api.recordings.list(),
        api.settings.get(),
        api.app.getDashboardSummary(),
      ]);
      set({
        devices: unwrap(devicesRes),
        groups: unwrap(groupsRes),
        events: unwrap(eventsRes),
        recordings: unwrap(recRes),
        settings: unwrap(settingsRes),
        summary: unwrap(sumRes),
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createDevice: async (input) => {
    const api = getApi();
    const device = unwrap(await api.devices.create(input));
    await get().refreshAll();
    return device;
  },

  updateDevice: async (input) => {
    const api = getApi();
    const device = unwrap(await api.devices.update(input));
    await get().refreshAll();
    return device;
  },

  deleteDevice: async (id) => {
    const api = getApi();
    unwrap(await api.devices.delete(id));
    await get().refreshAll();
  },

  testDeviceConnection: async (id) => {
    const api = getApi();
    set((s) => ({ testingDeviceIds: { ...s.testingDeviceIds, [id]: true } }));
    try {
      const result = unwrap(await api.devices.testConnection(id));
      await get().refreshAll();
      return result;
    } finally {
      set((s) => {
        const next = { ...s.testingDeviceIds };
        delete next[id];
        return { testingDeviceIds: next };
      });
    }
  },

  testDraftConnection: async (input) => {
    const api = getApi();
    return unwrap(await api.devices.testDraftConnection(input));
  },

  upsertChannel: async (input) => {
    const api = getApi();
    unwrap(await api.devices.upsertChannel(input));
    await get().refreshAll();
  },

  deleteChannel: async (channelId) => {
    const api = getApi();
    unwrap(await api.devices.deleteChannel(channelId));
    await get().refreshAll();
  },

  createGroup: async (input) => {
    const api = getApi();
    const grp = unwrap(await api.groups.create(input));
    await get().refreshAll();
    return grp;
  },

  updateGroup: async (input) => {
    const api = getApi();
    const grp = unwrap(await api.groups.update(input));
    await get().refreshAll();
    return grp;
  },

  deleteGroup: async (id) => {
    const api = getApi();
    unwrap(await api.groups.delete(id));
    await get().refreshAll();
  },

  acknowledgeEvent: async (id) => {
    const api = getApi();
    unwrap(await api.events.acknowledge(id));
    await get().refreshAll();
  },

  updateSettings: async (partial) => {
    const api = getApi();
    const updated = unwrap(await api.settings.update(partial));
    set({ settings: updated });
    return updated;
  },
}));
