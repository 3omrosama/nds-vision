import { ZodError } from 'zod';
import type { IpcMain } from 'electron';
import type { IpcResult } from '../../shared/contracts';
import type { VmsEngine } from '../core/vms-engine';
import { ALLOWED_IPC_CHANNELS, IPC_CHANNELS, type IpcChannel } from './channels';
import { validateIpcSender, type IpcOriginPolicy } from './origin-validator';
import {
  createDeviceSchema,
  createGroupSchema,
  eventLimitSchema,
  idSchema,
  updateDeviceSchema,
  updateGroupSchema,
  updateSettingsSchema,
  upsertChannelSchema,
} from './validators';

export interface AppRuntimeMeta {
  version: string;
  platform: string;
  electron: string;
}

export type IpcHandlerMap = Record<IpcChannel, (payload?: unknown) => Promise<IpcResult<unknown>>>;

async function wrapResult<T>(fn: () => Promise<T> | T): Promise<IpcResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof ZodError) {
      const details = err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      return { ok: false, error: `Validation error: ${details}` };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function createIpcHandlers(engine: VmsEngine, runtimeMeta: AppRuntimeMeta): IpcHandlerMap {
  return {
    [IPC_CHANNELS.APP_GET_VERSION]: () => wrapResult(() => runtimeMeta),

    [IPC_CHANNELS.APP_GET_DASHBOARD_SUMMARY]: () =>
      wrapResult(() => engine.getDashboardSummary()),

    [IPC_CHANNELS.VENDORS_LIST]: () => wrapResult(() => engine.adapters.listMetadata()),

    [IPC_CHANNELS.DEVICES_LIST]: () => wrapResult(() => engine.devices.list()),

    [IPC_CHANNELS.DEVICES_GET]: (payload) =>
      wrapResult(() => {
        const id = idSchema.parse(payload);
        return engine.devices.get(id);
      }),

    [IPC_CHANNELS.DEVICES_CREATE]: (payload) =>
      wrapResult(() => {
        const input = createDeviceSchema.parse(payload);
        return engine.devices.create(input);
      }),

    [IPC_CHANNELS.DEVICES_UPDATE]: (payload) =>
      wrapResult(() => {
        const input = updateDeviceSchema.parse(payload);
        return engine.devices.update(input);
      }),

    [IPC_CHANNELS.DEVICES_DELETE]: (payload) =>
      wrapResult(() => {
        const id = idSchema.parse(payload);
        return { deleted: engine.devices.delete(id) };
      }),

    [IPC_CHANNELS.DEVICES_TEST_CONNECTION]: (payload) =>
      wrapResult(async () => {
        const id = idSchema.parse(payload);
        const settings = engine.settings.getAll();
        return engine.devices.testConnection(
          id,
          settings.connectionTimeoutMs,
          settings.desktopNotifications
        );
      }),

    [IPC_CHANNELS.DEVICES_TEST_DRAFT_CONNECTION]: (payload) =>
      wrapResult(async () => {
        const input = createDeviceSchema.parse(payload);
        const settings = engine.settings.getAll();
        return engine.devices.testDraftConnection(input, settings.connectionTimeoutMs);
      }),

    [IPC_CHANNELS.DEVICES_UPSERT_CHANNEL]: (payload) =>
      wrapResult(() => {
        const input = upsertChannelSchema.parse(payload);
        return engine.devices.upsertChannel(input);
      }),

    [IPC_CHANNELS.DEVICES_DELETE_CHANNEL]: (payload) =>
      wrapResult(() => {
        const channelId = idSchema.parse(payload);
        return { deleted: engine.devices.deleteChannel(channelId) };
      }),

    [IPC_CHANNELS.GROUPS_LIST]: () => wrapResult(() => engine.groups.list()),

    [IPC_CHANNELS.GROUPS_CREATE]: (payload) =>
      wrapResult(() => {
        const input = createGroupSchema.parse(payload);
        return engine.groups.create(input);
      }),

    [IPC_CHANNELS.GROUPS_UPDATE]: (payload) =>
      wrapResult(() => {
        const input = updateGroupSchema.parse(payload);
        return engine.groups.update(input);
      }),

    [IPC_CHANNELS.GROUPS_DELETE]: (payload) =>
      wrapResult(() => {
        const id = idSchema.parse(payload);
        return { deleted: engine.groups.delete(id) };
      }),

    [IPC_CHANNELS.EVENTS_LIST]: (payload) =>
      wrapResult(() => {
        const limit = eventLimitSchema.parse(payload);
        return engine.events.list(limit ?? 100);
      }),

    [IPC_CHANNELS.EVENTS_ACKNOWLEDGE]: (payload) =>
      wrapResult(() => {
        const id = idSchema.parse(payload);
        return { acknowledged: engine.events.acknowledge(id) };
      }),

    [IPC_CHANNELS.RECORDINGS_LIST]: () => wrapResult(() => engine.listRecordings()),

    [IPC_CHANNELS.SETTINGS_GET]: () => wrapResult(() => engine.settings.getAll()),

    [IPC_CHANNELS.SETTINGS_UPDATE]: (payload) =>
      wrapResult(() => {
        const partial = updateSettingsSchema.parse(payload);
        // Validate against live StreamManager BEFORE persisting to SQLite so state stays consistent.
        if (partial.maxConcurrentStreams !== undefined) {
          engine.streams.setMaxConcurrentStreams(partial.maxConcurrentStreams);
        }
        return engine.settings.update(partial);
      }),
  };
}

export function registerIpcHandlers(
  ipcMain: IpcMain,
  engine: VmsEngine,
  runtimeMeta: AppRuntimeMeta,
  originPolicy: IpcOriginPolicy
): void {
  const handlers = createIpcHandlers(engine, runtimeMeta);

  for (const [channel, handler] of Object.entries(handlers)) {
    if (!ALLOWED_IPC_CHANNELS.has(channel)) {
      throw new Error(`Attempted to register disallowed IPC channel: ${channel}`);
    }
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, payload) => {
      const check = validateIpcSender(event, originPolicy);
      if (!check.allowed) {
        engine.logger.warn('Blocked IPC call from untrusted sender', {
          channel,
          reason: check.reason,
          senderUrl: event.senderFrame?.url ?? '',
        });
        return { ok: false, error: `Untrusted IPC sender: ${check.reason ?? 'rejected'}` };
      }

      return handler(payload);
    });
  }
}
