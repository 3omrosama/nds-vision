import type { DashboardSummary, RecordingRecord } from '../../shared/contracts';
import type { IDatabase } from '../database/types';
import { runMigrations } from '../database/migrator';
import { CredentialStore, type ICredentialCipher } from './credential-store';
import { Logger } from './logger';
import { SettingsService } from './settings-service';
import { EventEngine } from '../events/event-bus';
import { StreamManager } from '../streaming/stream-manager';
import { VendorAdapterRegistry } from '../vendors/registry';
import { DeviceService } from '../devices/device-service';
import { GroupService } from '../devices/group-service';

export interface VmsEngineOptions {
  db: IDatabase;
  cipher: ICredentialCipher;
  baseDataDir: string;
  logger?: Logger;
  notifyDesktop?: (title: string, body: string) => void;
}

interface RecordingRow {
  id: string;
  device_id: string;
  channel_id: string;
  source: 'local' | 'device';
  file_path: string | null;
  start_time: string;
  end_time: string | null;
  size_bytes: number | null;
  codec: string | null;
  created_at: string;
}

export class VmsEngine {
  readonly db: IDatabase;
  readonly logger: Logger;
  readonly credentials: CredentialStore;
  readonly settings: SettingsService;
  readonly events: EventEngine;
  readonly streams: StreamManager;
  readonly adapters: VendorAdapterRegistry;
  readonly groups: GroupService;
  readonly devices: DeviceService;

  constructor(options: VmsEngineOptions) {
    this.db = options.db;
    this.logger = options.logger ?? new Logger('NDSVision');

    const applied = runMigrations(this.db);
    if (applied.length > 0) {
      this.logger.info('Applied SQLite migrations', { versions: applied });
    }

    this.credentials = new CredentialStore(this.db, options.cipher);
    this.settings = new SettingsService(this.db, options.baseDataDir);
    this.events = new EventEngine(this.db, this.logger, options.notifyDesktop);
    const currentSettings = this.settings.getAll();
    this.streams = new StreamManager(this.logger, currentSettings.maxConcurrentStreams);
    this.adapters = VendorAdapterRegistry.createDefault();
    this.groups = new GroupService(this.db);
    this.devices = new DeviceService({
      db: this.db,
      credentials: this.credentials,
      adapters: this.adapters,
      events: this.events,
      logger: this.logger,
    });
  }

  getDashboardSummary(): DashboardSummary {
    const devices = this.devices.list();
    let onlineDevices = 0;
    let offlineDevices = 0;
    let unknownDevices = 0;
    let totalChannels = 0;

    for (const dev of devices) {
      if (dev.status === 'online') onlineDevices++;
      else if (dev.status === 'offline' || dev.status === 'error') offlineDevices++;
      else unknownDevices++;
      totalChannels += dev.channels.length;
    }

    const groups = this.groups.list();

    return {
      totalDevices: devices.length,
      onlineDevices,
      offlineDevices,
      unknownDevices,
      totalChannels,
      activeStreams: this.streams.getActiveCount(),
      totalGroups: groups.length,
      unacknowledgedEvents: this.events.countUnacknowledged(),
      recentEvents: this.events.list(12),
      encryptionStatus: this.credentials.getStatus(),
    };
  }

  listRecordings(): RecordingRecord[] {
    const rows = this.db.all<RecordingRow>(
      `SELECT id, device_id, channel_id, source, file_path, start_time, end_time, size_bytes, codec, created_at
       FROM recordings
       ORDER BY start_time DESC
       LIMIT 200`
    );
    return rows.map((row) => ({
      id: row.id,
      deviceId: row.device_id,
      channelId: row.channel_id,
      source: row.source,
      filePath: row.file_path,
      startTime: row.start_time,
      endTime: row.end_time,
      sizeBytes: row.size_bytes,
      codec: row.codec,
      createdAt: row.created_at,
    }));
  }

  async shutdown(): Promise<void> {
    this.logger.info('Shutting down VMS Core Engine');
    await this.streams.stopAll({ markDisposed: true });
    this.db.close();
  }
}
