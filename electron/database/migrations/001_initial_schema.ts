import type { IDatabase, Migration } from '../types';

export const initialSchemaMigration: Migration = {
  version: 1,
  name: '001_initial_schema',
  up(db: IDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS camera_groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        location TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS device_credentials (
        ref_id TEXT PRIMARY KEY,
        encrypted_payload TEXT NOT NULL,
        encryption_method TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        vendor TEXT NOT NULL,
        host TEXT NOT NULL,
        http_port INTEGER NOT NULL DEFAULT 80,
        https_port INTEGER NOT NULL DEFAULT 443,
        onvif_port INTEGER NOT NULL DEFAULT 80,
        rtsp_port INTEGER NOT NULL DEFAULT 554,
        use_https INTEGER NOT NULL DEFAULT 0,
        username TEXT NOT NULL DEFAULT '',
        credential_ref TEXT REFERENCES device_credentials(ref_id) ON DELETE SET NULL,
        manual_rtsp_url TEXT,
        group_id TEXT REFERENCES camera_groups(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'unknown',
        last_error TEXT,
        last_checked_at TEXT,
        manufacturer TEXT,
        model TEXT,
        firmware_version TEXT,
        serial_number TEXT,
        hardware_id TEXT,
        capabilities_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_devices_group_id ON devices(group_id);
      CREATE INDEX IF NOT EXISTS idx_devices_vendor ON devices(vendor);
      CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);

      CREATE TABLE IF NOT EXISTS camera_channels (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        channel_number INTEGER NOT NULL,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        ptz_supported INTEGER NOT NULL DEFAULT 0,
        audio_supported INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'unknown',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(device_id, channel_number)
      );

      CREATE INDEX IF NOT EXISTS idx_channels_device_id ON camera_channels(device_id);

      CREATE TABLE IF NOT EXISTS stream_configs (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES camera_channels(id) ON DELETE CASCADE,
        profile_type TEXT NOT NULL CHECK(profile_type IN ('main', 'sub')),
        rtsp_url TEXT NOT NULL,
        codec TEXT,
        resolution TEXT,
        fps INTEGER,
        bitrate_kbps INTEGER,
        audio_enabled INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(channel_id, profile_type)
      );

      CREATE INDEX IF NOT EXISTS idx_stream_configs_channel_id ON stream_configs(channel_id);

      CREATE TABLE IF NOT EXISTS favorites (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        layout_type TEXT NOT NULL,
        layout_config_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
        channel_id TEXT REFERENCES camera_channels(id) ON DELETE SET NULL,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata_json TEXT,
        acknowledged INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_events_device_id ON events(device_id);

      CREATE TABLE IF NOT EXISTS recordings (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        channel_id TEXT NOT NULL REFERENCES camera_channels(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK(source IN ('local', 'device')),
        file_path TEXT,
        start_time TEXT NOT NULL,
        end_time TEXT,
        size_bytes INTEGER,
        codec TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recordings_device_channel ON recordings(device_id, channel_id, start_time DESC);
    `);
  },
};
