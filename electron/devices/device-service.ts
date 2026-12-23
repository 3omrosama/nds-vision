import crypto from 'node:crypto';
import type {
  CameraChannel,
  ConnectivityTestResult,
  CreateDeviceInput,
  DeviceRecord,
  DeviceStatus,
  StreamConfig,
  StreamProfileType,
  UpdateDeviceInput,
  UpsertChannelInput,
  VendorCapabilities,
  VendorId,
} from '../../shared/contracts';
import type { IDatabase } from '../database/types';
import type { CredentialStore } from '../core/credential-store';
import type { Logger } from '../core/logger';
import type { EventEngine } from '../events/event-bus';
import type { VendorAdapterRegistry } from '../vendors/registry';
import { createBaseCapabilities } from '../vendors/types';

interface DeviceRow {
  id: string;
  name: string;
  vendor: VendorId;
  host: string;
  http_port: number;
  https_port: number;
  onvif_port: number;
  rtsp_port: number;
  use_https: number;
  username: string;
  credential_ref: string | null;
  manual_rtsp_url: string | null;
  group_id: string | null;
  status: DeviceStatus;
  last_error: string | null;
  last_checked_at: string | null;
  manufacturer: string | null;
  model: string | null;
  firmware_version: string | null;
  serial_number: string | null;
  hardware_id: string | null;
  capabilities_json: string;
  created_at: string;
  updated_at: string;
}

interface ChannelRow {
  id: string;
  device_id: string;
  channel_number: number;
  name: string;
  enabled: number;
  ptz_supported: number;
  audio_supported: number;
  status: DeviceStatus;
  created_at: string;
  updated_at: string;
}

interface StreamRow {
  id: string;
  channel_id: string;
  profile_type: StreamProfileType;
  rtsp_url: string;
  codec: string | null;
  resolution: string | null;
  fps: number | null;
  bitrate_kbps: number | null;
  audio_enabled: number;
  updated_at: string;
}

function parseCapabilities(raw: string): VendorCapabilities {
  try {
    return createBaseCapabilities(JSON.parse(raw) as Partial<VendorCapabilities>);
  } catch {
    return createBaseCapabilities();
  }
}

export class DeviceService {
  private readonly db: IDatabase;
  private readonly credentials: CredentialStore;
  private readonly adapters: VendorAdapterRegistry;
  private readonly events: EventEngine;
  private readonly logger: Logger;

  constructor(params: {
    db: IDatabase;
    credentials: CredentialStore;
    adapters: VendorAdapterRegistry;
    events: EventEngine;
    logger: Logger;
  }) {
    this.db = params.db;
    this.credentials = params.credentials;
    this.adapters = params.adapters;
    this.events = params.events;
    this.logger = params.logger.child('DeviceService');
  }

  private loadChannelsForDevice(deviceId: string): CameraChannel[] {
    const channelRows = this.db.all<ChannelRow>(
      `SELECT id, device_id, channel_number, name, enabled, ptz_supported, audio_supported, status, created_at, updated_at
       FROM camera_channels
       WHERE device_id = ?
       ORDER BY channel_number ASC`,
      [deviceId]
    );

    return channelRows.map((ch) => {
      const streamRows = this.db.all<StreamRow>(
        `SELECT id, channel_id, profile_type, rtsp_url, codec, resolution, fps, bitrate_kbps, audio_enabled, updated_at
         FROM stream_configs
         WHERE channel_id = ?
         ORDER BY profile_type ASC`,
        [ch.id]
      );

      const streams: StreamConfig[] = streamRows.map((st) => ({
        id: st.id,
        channelId: st.channel_id,
        profileType: st.profile_type,
        rtspUrl: st.rtsp_url,
        codec: st.codec,
        resolution: st.resolution,
        fps: st.fps,
        bitrateKbps: st.bitrate_kbps,
        audioEnabled: st.audio_enabled === 1,
        updatedAt: st.updated_at,
      }));

      return {
        id: ch.id,
        deviceId: ch.device_id,
        channelNumber: ch.channel_number,
        name: ch.name,
        enabled: ch.enabled === 1,
        ptzSupported: ch.ptz_supported === 1,
        audioSupported: ch.audio_supported === 1,
        status: ch.status,
        streams,
        createdAt: ch.created_at,
        updatedAt: ch.updated_at,
      };
    });
  }

  private mapDeviceRow(row: DeviceRow): DeviceRecord {
    return {
      id: row.id,
      name: row.name,
      vendor: row.vendor,
      host: row.host,
      httpPort: row.http_port,
      httpsPort: row.https_port,
      onvifPort: row.onvif_port,
      rtspPort: row.rtsp_port,
      useHttps: row.use_https === 1,
      username: row.username,
      hasCredentials: this.credentials.hasSecret(row.credential_ref),
      manualRtspUrl: row.manual_rtsp_url,
      groupId: row.group_id,
      status: row.status,
      lastError: row.last_error,
      lastCheckedAt: row.last_checked_at,
      deviceInfo: {
        manufacturer: row.manufacturer,
        model: row.model,
        firmwareVersion: row.firmware_version,
        serialNumber: row.serial_number,
        hardwareId: row.hardware_id,
      },
      capabilities: parseCapabilities(row.capabilities_json),
      channels: this.loadChannelsForDevice(row.id),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  list(): DeviceRecord[] {
    const rows = this.db.all<DeviceRow>(
      `SELECT * FROM devices ORDER BY name COLLATE NOCASE ASC`
    );
    return rows.map((row) => this.mapDeviceRow(row));
  }

  get(id: string): DeviceRecord | null {
    const row = this.db.get<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [id]);
    return row ? this.mapDeviceRow(row) : null;
  }

  create(input: CreateDeviceInput): DeviceRecord {
    const adapter = this.adapters.get(input.vendor);
    const id = `dev_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const trimmedManualRtsp = input.manualRtspUrl?.trim() || null;

    this.db.transaction(() => {
      let credentialRef: string | null = null;
      if (input.password && input.password.length > 0) {
        credentialRef = this.credentials.saveSecret(input.password);
      }

      this.db.run(
        `INSERT INTO devices (
          id, name, vendor, host, http_port, https_port, onvif_port, rtsp_port,
          use_https, username, credential_ref, manual_rtsp_url, group_id,
          status, last_error, last_checked_at, capabilities_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', NULL, NULL, ?, ?, ?)`,
        [
          id,
          input.name.trim(),
          input.vendor,
          input.host.trim(),
          input.httpPort,
          input.httpsPort,
          input.onvifPort,
          input.rtspPort,
          input.useHttps ? 1 : 0,
          input.username.trim(),
          credentialRef,
          trimmedManualRtsp,
          input.groupId ?? null,
          JSON.stringify(adapter.metadata.capabilities),
          now,
          now,
        ]
      );

      // If a manual RTSP URL is configured, create Channel 1 with its main stream automatically
      if (trimmedManualRtsp) {
        const channelId = `ch_${crypto.randomUUID()}`;
        this.db.run(
          `INSERT INTO camera_channels (
            id, device_id, channel_number, name, enabled, ptz_supported, audio_supported, status, created_at, updated_at
          ) VALUES (?, ?, 1, ?, 1, 0, 0, 'unknown', ?, ?)`,
          [channelId, id, `${input.name.trim()} - Main Camera`, now, now]
        );
        this.db.run(
          `INSERT INTO stream_configs (
            id, channel_id, profile_type, rtsp_url, audio_enabled, updated_at
          ) VALUES (?, ?, 'main', ?, 0, ?)`,
          [`str_${crypto.randomUUID()}`, channelId, trimmedManualRtsp, now]
        );
      }
    });

    this.logger.info('Created device', {
      deviceId: id,
      vendor: input.vendor,
      host: input.host.trim(),
    });

    this.events.record({
      deviceId: id,
      category: 'device_config',
      severity: 'info',
      title: `Device added: ${input.name.trim()}`,
      message: `Added ${adapter.metadata.displayName} device at ${input.host.trim()}. Run connectivity test to verify live reachability.`,
    });

    return this.get(id)!;
  }

  update(input: UpdateDeviceInput): DeviceRecord {
    const existingRow = this.db.get<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [input.id]);
    if (!existingRow) {
      throw new Error(`Device not found: ${input.id}`);
    }

    const nextVendor = input.vendor ?? existingRow.vendor;
    const adapter = this.adapters.get(nextVendor);
    const now = new Date().toISOString();

    this.db.transaction(() => {
      let nextCredentialRef = existingRow.credential_ref;
      if (input.password !== undefined) {
        if (input.password === '') {
          this.credentials.deleteSecret(existingRow.credential_ref);
          nextCredentialRef = null;
        } else {
          nextCredentialRef = this.credentials.saveSecret(input.password, existingRow.credential_ref);
        }
      }

      const capabilitiesJson =
        input.vendor && input.vendor !== existingRow.vendor
          ? JSON.stringify(adapter.metadata.capabilities)
          : existingRow.capabilities_json;

      this.db.run(
        `UPDATE devices SET
          name = ?,
          vendor = ?,
          host = ?,
          http_port = ?,
          https_port = ?,
          onvif_port = ?,
          rtsp_port = ?,
          use_https = ?,
          username = ?,
          credential_ref = ?,
          manual_rtsp_url = ?,
          group_id = ?,
          capabilities_json = ?,
          updated_at = ?
         WHERE id = ?`,
        [
          input.name !== undefined ? input.name.trim() : existingRow.name,
          nextVendor,
          input.host !== undefined ? input.host.trim() : existingRow.host,
          input.httpPort ?? existingRow.http_port,
          input.httpsPort ?? existingRow.https_port,
          input.onvifPort ?? existingRow.onvif_port,
          input.rtspPort ?? existingRow.rtsp_port,
          input.useHttps !== undefined ? (input.useHttps ? 1 : 0) : existingRow.use_https,
          input.username !== undefined ? input.username.trim() : existingRow.username,
          nextCredentialRef,
          input.manualRtspUrl !== undefined
            ? input.manualRtspUrl?.trim() || null
            : existingRow.manual_rtsp_url,
          input.groupId !== undefined ? input.groupId : existingRow.group_id,
          capabilitiesJson,
          now,
          input.id,
        ]
      );
    });

    this.logger.info('Updated device', { deviceId: input.id, vendor: nextVendor });
    return this.get(input.id)!;
  }

  delete(id: string): boolean {
    const existingRow = this.db.get<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [id]);
    if (!existingRow) return false;

    this.db.transaction(() => {
      this.db.run(`DELETE FROM devices WHERE id = ?`, [id]);
      if (existingRow.credential_ref) {
        this.credentials.deleteSecret(existingRow.credential_ref);
      }
    });

    this.events.record({
      category: 'device_config',
      severity: 'info',
      title: `Device removed: ${existingRow.name}`,
      message: `Removed device ${existingRow.name} (${existingRow.host}) and purged its encrypted credentials.`,
    });

    this.logger.info('Deleted device', { deviceId: id });
    return true;
  }

  upsertChannel(input: UpsertChannelInput): CameraChannel {
    const device = this.get(input.deviceId);
    if (!device) {
      throw new Error(`Device not found: ${input.deviceId}`);
    }

    const now = new Date().toISOString();
    let channelId = input.id;

    this.db.transaction(() => {
      if (channelId) {
        this.db.run(
          `UPDATE camera_channels
           SET channel_number = ?, name = ?, enabled = ?, ptz_supported = ?, audio_supported = ?, updated_at = ?
           WHERE id = ? AND device_id = ?`,
          [
            input.channelNumber,
            input.name.trim(),
            input.enabled ? 1 : 0,
            input.ptzSupported ? 1 : 0,
            input.audioSupported ? 1 : 0,
            now,
            channelId,
            input.deviceId,
          ]
        );
      } else {
        const existingByNumber = this.db.get<{ id: string }>(
          `SELECT id FROM camera_channels WHERE device_id = ? AND channel_number = ?`,
          [input.deviceId, input.channelNumber]
        );
        if (existingByNumber) {
          channelId = existingByNumber.id;
          this.db.run(
            `UPDATE camera_channels
             SET name = ?, enabled = ?, ptz_supported = ?, audio_supported = ?, updated_at = ?
             WHERE id = ?`,
            [
              input.name.trim(),
              input.enabled ? 1 : 0,
              input.ptzSupported ? 1 : 0,
              input.audioSupported ? 1 : 0,
              now,
              channelId,
            ]
          );
        } else {
          channelId = `ch_${crypto.randomUUID()}`;
          this.db.run(
            `INSERT INTO camera_channels (
              id, device_id, channel_number, name, enabled, ptz_supported, audio_supported, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              channelId,
              input.deviceId,
              input.channelNumber,
              input.name.trim(),
              input.enabled ? 1 : 0,
              input.ptzSupported ? 1 : 0,
              input.audioSupported ? 1 : 0,
              device.status,
              now,
              now,
            ]
          );
        }
      }

      const syncStream = (profileType: StreamProfileType, url?: string) => {
        if (url === undefined) return;
        const trimmed = url.trim();
        if (!trimmed) {
          this.db.run(
            `DELETE FROM stream_configs WHERE channel_id = ? AND profile_type = ?`,
            [channelId!, profileType]
          );
          return;
        }
        this.db.run(
          `INSERT INTO stream_configs (id, channel_id, profile_type, rtsp_url, audio_enabled, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(channel_id, profile_type) DO UPDATE SET
             rtsp_url = excluded.rtsp_url,
             updated_at = excluded.updated_at`,
          [
            `str_${crypto.randomUUID()}`,
            channelId!,
            profileType,
            trimmed,
            input.audioSupported ? 1 : 0,
            now,
          ]
        );
      };

      syncStream('main', input.mainStreamUrl);
      syncStream('sub', input.subStreamUrl);
    });

    const channels = this.loadChannelsForDevice(input.deviceId);
    const updated = channels.find((c) => c.id === channelId);
    if (!updated) {
      throw new Error('Failed to retrieve updated channel');
    }
    return updated;
  }

  deleteChannel(channelId: string): boolean {
    const res = this.db.run(`DELETE FROM camera_channels WHERE id = ?`, [channelId]);
    return res.changes > 0;
  }

  async testDraftConnection(
    input: CreateDeviceInput,
    timeoutMs = 5000
  ): Promise<ConnectivityTestResult> {
    const adapter = this.adapters.get(input.vendor);
    return adapter.testConnection({
      name: input.name,
      vendor: input.vendor,
      host: input.host.trim(),
      httpPort: input.httpPort,
      httpsPort: input.httpsPort,
      onvifPort: input.onvifPort,
      rtspPort: input.rtspPort,
      useHttps: input.useHttps,
      username: input.username.trim(),
      password: input.password ?? null,
      manualRtspUrl: input.manualRtspUrl ?? null,
      timeoutMs,
    });
  }

  async testConnection(
    deviceId: string,
    timeoutMs = 5000,
    sendDesktopNotification = false
  ): Promise<ConnectivityTestResult> {
    const row = this.db.get<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [deviceId]);
    if (!row) {
      throw new Error(`Device not found: ${deviceId}`);
    }

    const adapter = this.adapters.get(row.vendor);
    const password = this.credentials.getSecret(row.credential_ref);

    const result = await adapter.testConnection({
      deviceId: row.id,
      name: row.name,
      vendor: row.vendor,
      host: row.host,
      httpPort: row.http_port,
      httpsPort: row.https_port,
      onvifPort: row.onvif_port,
      rtspPort: row.rtsp_port,
      useHttps: row.use_https === 1,
      username: row.username,
      password,
      manualRtspUrl: row.manual_rtsp_url,
      timeoutMs,
    });

    const nextStatus: DeviceStatus = result.reachable ? 'online' : 'offline';
    const prevStatus = row.status;
    const now = result.checkedAt;

    this.db.transaction(() => {
      this.db.run(
        `UPDATE devices
         SET status = ?, last_error = ?, last_checked_at = ?, manufacturer = COALESCE(?, manufacturer), updated_at = ?
         WHERE id = ?`,
        [
          nextStatus,
          result.reachable ? null : result.message,
          now,
          result.serverHeader ?? null,
          now,
          deviceId,
        ]
      );
      this.db.run(
        `UPDATE camera_channels SET status = ?, updated_at = ? WHERE device_id = ?`,
        [nextStatus, now, deviceId]
      );
    });

    if (prevStatus !== nextStatus || !result.reachable) {
      const recovered = prevStatus === 'offline' && nextStatus === 'online';
      this.events.record(
        {
          deviceId,
          category: 'connectivity',
          severity: result.reachable ? 'info' : 'warning',
          title: result.reachable
            ? recovered
              ? `Device recovered: ${row.name}`
              : `Device online: ${row.name}`
            : `Device offline: ${row.name}`,
          message: result.message,
          metadata: {
            protocol: result.protocol,
            latencyMs: result.latencyMs,
            statusCode: result.statusCode ?? null,
          },
        },
        { sendDesktopNotification: sendDesktopNotification && (!result.reachable || recovered) }
      );
    }

    return {
      ...result,
      deviceId,
    };
  }
}
