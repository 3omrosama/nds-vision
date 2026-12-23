import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { EventCategory, EventSeverity, VmsEventRecord } from '../../shared/contracts';
import type { IDatabase } from '../database/types';
import type { Logger } from '../core/logger';

export interface RecordEventInput {
  deviceId?: string | null;
  channelId?: string | null;
  category: EventCategory;
  severity: EventSeverity;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}

interface EventRow {
  id: string;
  device_id: string | null;
  channel_id: string | null;
  category: EventCategory;
  severity: EventSeverity;
  title: string;
  message: string;
  metadata_json: string | null;
  acknowledged: number;
  created_at: string;
}

export class EventEngine extends EventEmitter {
  private readonly db: IDatabase;
  private readonly logger: Logger;
  private readonly notifyDesktop?: (title: string, body: string) => void;

  constructor(
    db: IDatabase,
    logger: Logger,
    notifyDesktop?: (title: string, body: string) => void
  ) {
    super();
    this.db = db;
    this.logger = logger.child('EventEngine');
    this.notifyDesktop = notifyDesktop;
  }

  record(input: RecordEventInput, options?: { sendDesktopNotification?: boolean }): VmsEventRecord {
    const id = `evt_${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    const metadataJson = input.metadata ? JSON.stringify(input.metadata) : null;

    this.db.run(
      `INSERT INTO events (id, device_id, channel_id, category, severity, title, message, metadata_json, acknowledged, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        id,
        input.deviceId ?? null,
        input.channelId ?? null,
        input.category,
        input.severity,
        input.title,
        input.message,
        metadataJson,
        createdAt,
      ]
    );

    const record: VmsEventRecord = {
      id,
      deviceId: input.deviceId ?? null,
      channelId: input.channelId ?? null,
      category: input.category,
      severity: input.severity,
      title: input.title,
      message: input.message,
      metadataJson,
      acknowledged: false,
      createdAt,
    };

    this.logger.info(`Event recorded [${input.category}/${input.severity}]: ${input.title}`, {
      eventId: id,
      deviceId: input.deviceId ?? null,
    });

    this.emit('event', record);

    if (options?.sendDesktopNotification && this.notifyDesktop) {
      this.notifyDesktop(input.title, input.message);
    }

    return record;
  }

  list(limit = 100): VmsEventRecord[] {
    const safeLimit = Math.max(1, Math.min(limit, 500));
    const rows = this.db.all<EventRow>(
      `SELECT id, device_id, channel_id, category, severity, title, message, metadata_json, acknowledged, created_at
       FROM events
       ORDER BY created_at DESC
       LIMIT ?`,
      [safeLimit]
    );
    return rows.map((row) => ({
      id: row.id,
      deviceId: row.device_id,
      channelId: row.channel_id,
      category: row.category,
      severity: row.severity,
      title: row.title,
      message: row.message,
      metadataJson: row.metadata_json,
      acknowledged: row.acknowledged === 1,
      createdAt: row.created_at,
    }));
  }

  countUnacknowledged(): number {
    const row = this.db.get<{ count: number }>(
      `SELECT COUNT(1) AS count FROM events WHERE acknowledged = 0`
    );
    return row?.count ?? 0;
  }

  acknowledge(id: string): boolean {
    const result = this.db.run(`UPDATE events SET acknowledged = 1 WHERE id = ?`, [id]);
    return result.changes > 0;
  }
}
