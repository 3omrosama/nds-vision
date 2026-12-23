import type { IDatabase, Migration } from './types';
import { initialSchemaMigration } from './migrations/001_initial_schema';

export const ALL_MIGRATIONS: Migration[] = [initialSchemaMigration];

export function runMigrations(db: IDatabase, migrations: Migration[] = ALL_MIGRATIONS): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.all<{ version: number }>(
    `SELECT version FROM schema_migrations ORDER BY version ASC`
  );
  const appliedVersions = new Set(appliedRows.map((row) => row.version));

  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const newlyApplied: number[] = [];

  for (const migration of sorted) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }

    db.transaction(() => {
      migration.up(db);
      db.run(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        [migration.version, migration.name, new Date().toISOString()]
      );
    });

    newlyApplied.push(migration.version);
  }

  return newlyApplied;
}
