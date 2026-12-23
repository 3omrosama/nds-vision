import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  CreateDeviceInput,
  CreateGroupInput,
  NdsVisionApi,
  UpdateDeviceInput,
  UpdateGroupInput,
  UpsertChannelInput,
} from '../shared/contracts';
import { ALLOWED_IPC_CHANNELS, IPC_CHANNELS, type IpcChannel } from './ipc/channels';

function invokeChannel<T>(channel: IpcChannel, payload?: unknown): Promise<T> {
  if (!ALLOWED_IPC_CHANNELS.has(channel)) {
    return Promise.reject(new Error(`Blocked disallowed IPC channel: ${channel}`));
  }
  return ipcRenderer.invoke(channel, payload) as Promise<T>;
}

const api: NdsVisionApi = {
  app: {
    getVersion: () => invokeChannel(IPC_CHANNELS.APP_GET_VERSION),
    getDashboardSummary: () => invokeChannel(IPC_CHANNELS.APP_GET_DASHBOARD_SUMMARY),
  },
  vendors: {
    list: () => invokeChannel(IPC_CHANNELS.VENDORS_LIST),
  },
  devices: {
    list: () => invokeChannel(IPC_CHANNELS.DEVICES_LIST),
    get: (id: string) => invokeChannel(IPC_CHANNELS.DEVICES_GET, id),
    create: (input: CreateDeviceInput) => invokeChannel(IPC_CHANNELS.DEVICES_CREATE, input),
    update: (input: UpdateDeviceInput) => invokeChannel(IPC_CHANNELS.DEVICES_UPDATE, input),
    delete: (id: string) => invokeChannel(IPC_CHANNELS.DEVICES_DELETE, id),
    testConnection: (id: string) => invokeChannel(IPC_CHANNELS.DEVICES_TEST_CONNECTION, id),
    testDraftConnection: (input: CreateDeviceInput) =>
      invokeChannel(IPC_CHANNELS.DEVICES_TEST_DRAFT_CONNECTION, input),
    upsertChannel: (input: UpsertChannelInput) =>
      invokeChannel(IPC_CHANNELS.DEVICES_UPSERT_CHANNEL, input),
    deleteChannel: (channelId: string) =>
      invokeChannel(IPC_CHANNELS.DEVICES_DELETE_CHANNEL, channelId),
  },
  groups: {
    list: () => invokeChannel(IPC_CHANNELS.GROUPS_LIST),
    create: (input: CreateGroupInput) => invokeChannel(IPC_CHANNELS.GROUPS_CREATE, input),
    update: (input: UpdateGroupInput) => invokeChannel(IPC_CHANNELS.GROUPS_UPDATE, input),
    delete: (id: string) => invokeChannel(IPC_CHANNELS.GROUPS_DELETE, id),
  },
  events: {
    list: (limit?: number) => invokeChannel(IPC_CHANNELS.EVENTS_LIST, limit),
    acknowledge: (id: string) => invokeChannel(IPC_CHANNELS.EVENTS_ACKNOWLEDGE, id),
  },
  recordings: {
    list: () => invokeChannel(IPC_CHANNELS.RECORDINGS_LIST),
  },
  settings: {
    get: () => invokeChannel(IPC_CHANNELS.SETTINGS_GET),
    update: (partial: Partial<AppSettings>) =>
      invokeChannel(IPC_CHANNELS.SETTINGS_UPDATE, partial),
  },
};

contextBridge.exposeInMainWorld('ndsVision', Object.freeze(api));
