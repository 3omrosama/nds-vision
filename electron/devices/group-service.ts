import crypto from 'node:crypto';
import type { CameraGroup, CreateGroupInput, UpdateGroupInput } from '../../shared/contracts';
import type { IDatabase } from '../database/types';

interface GroupRow {
  id: string;
  name: string;
  location: string;
  description: string;
  created_at: string;
  updated_at: string;
}

function mapGroup(row: GroupRow): CameraGroup {
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class GroupService {
  private readonly db: IDatabase;

  constructor(db: IDatabase) {
    this.db = db;
  }

  list(): CameraGroup[] {
    const rows = this.db.all<GroupRow>(
      `SELECT id, name, location, description, created_at, updated_at
       FROM camera_groups
       ORDER BY name COLLATE NOCASE ASC`
    );
    return rows.map(mapGroup);
  }

  get(id: string): CameraGroup | null {
    const row = this.db.get<GroupRow>(
      `SELECT id, name, location, description, created_at, updated_at
       FROM camera_groups WHERE id = ?`,
      [id]
    );
    return row ? mapGroup(row) : null;
  }

  create(input: CreateGroupInput): CameraGroup {
    const name = input.name.trim();
    if (!name) {
      throw new Error('Group name is required');
    }

    const existing = this.db.get<{ id: string }>(
      `SELECT id FROM camera_groups WHERE LOWER(name) = LOWER(?)`,
      [name]
    );
    if (existing) {
      throw new Error(`A group named "${name}" already exists`);
    }

    const id = `grp_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    this.db.run(
      `INSERT INTO camera_groups (id, name, location, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, name, (input.location ?? '').trim(), (input.description ?? '').trim(), now, now]
    );

    return this.get(id)!;
  }

  update(input: UpdateGroupInput): CameraGroup {
    const current = this.get(input.id);
    if (!current) {
      throw new Error(`Group not found: ${input.id}`);
    }

    const nextName = input.name !== undefined ? input.name.trim() : current.name;
    if (!nextName) {
      throw new Error('Group name cannot be empty');
    }

    const duplicate = this.db.get<{ id: string }>(
      `SELECT id FROM camera_groups WHERE LOWER(name) = LOWER(?) AND id != ?`,
      [nextName, input.id]
    );
    if (duplicate) {
      throw new Error(`A group named "${nextName}" already exists`);
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE camera_groups
       SET name = ?, location = ?, description = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextName,
        input.location !== undefined ? input.location.trim() : current.location,
        input.description !== undefined ? input.description.trim() : current.description,
        now,
        input.id,
      ]
    );

    return this.get(input.id)!;
  }

  delete(id: string): boolean {
    const res = this.db.run(`DELETE FROM camera_groups WHERE id = ?`, [id]);
    return res.changes > 0;
  }
}
