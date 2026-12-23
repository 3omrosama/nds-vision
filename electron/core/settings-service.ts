import path from 'node:path';
import type { AppSettings } from '../../shared/contracts';
import type { IDatabase } from '../database/types';

export function getDefaultSettings(baseDataDir: string): AppSettings {
  return {
    maxConcurrentStreams: 16,
    reconnectIntervalSec: 10,
    connectionTimeoutMs: 5000,
    defaultStreamProfile: 'sub',
    recordingsDir: path.join(baseDataDir, 'recordings'),
    snapshotsDir: path.join(baseDataDir, 'snapshots'),
    desktopNotifications: true,
    demoMode: false,
  };
}

interface SettingRow {
  key: string;
  value_json: string;
}

export class SettingsService {
  private readonly db: IDatabase;
  private readonly defaults: AppSettings;

  constructor(db: IDatabase, baseDataDir: string) {
    this.db = db;
    this.defaults = getDefaultSettings(baseDataDir);
  }

  getAll(): AppSettings {
    const rows = this.db.all<SettingRow>(`SELECT key, value_json FROM app_settings`);
    const merged: Record<string, unknown> = { ...this.defaults };
    for (const row of rows) {
      if (row.key in this.defaults) {
        try {
          merged[row.key] = JSON.parse(row.value_json);
        } catch {
          // Ignore malformed value and keep default
        }
      }
    }
    return merged as unknown as AppSettings;
  }

  update(partial: Partial<AppSettings>): AppSettings {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      for (const [key, value] of Object.entries(partial)) {
        if (value === undefined || !(key in this.defaults)) continue;
        this.db.run(
          `INSERT INTO app_settings (key, value_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             value_json = excluded.value_json,
             updated_at = excluded.updated_at`,
          [key, JSON.stringify(value), now]
        );
      }
    });
    return this.getAll();
  }
}
