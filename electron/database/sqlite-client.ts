import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic } from 'sql.js';
import type { IDatabase, SqlParam } from './types';

let cachedSqlJs: Promise<SqlJsStatic> | null = null;

function resolveWasmPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../../../node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
  ];
  if (typeof process.resourcesPath === 'string') {
    candidates.unshift(
      path.join(process.resourcesPath, 'app.asar.unpacked/node_modules/sql.js/dist/sql-wasm.wasm'),
      path.join(process.resourcesPath, 'sql-wasm.wasm')
    );
  }
  return candidates.find((p) => fs.existsSync(p));
}

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!cachedSqlJs) {
    const wasmPath = resolveWasmPath();
    cachedSqlJs = initSqlJs(
      wasmPath
        ? {
            locateFile: () => wasmPath,
          }
        : undefined
    );
  }
  return cachedSqlJs;
}

export class SqliteClient implements IDatabase {
  private readonly db: SqlJsDatabase;
  private readonly filePath: string | null;
  private inTransaction = false;
  private dirty = false;

  private constructor(db: SqlJsDatabase, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
    this.db.run('PRAGMA foreign_keys = ON;');
  }

  static async open(filePath: string | ':memory:'): Promise<SqliteClient> {
    const SQL = await getSqlJs();
    if (filePath === ':memory:') {
      return new SqliteClient(new SQL.Database(), null);
    }

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (fs.existsSync(filePath)) {
      const fileBuffer = fs.readFileSync(filePath);
      return new SqliteClient(new SQL.Database(fileBuffer), filePath);
    }

    const client = new SqliteClient(new SQL.Database(), filePath);
    client.flush();
    return client;
  }

  exec(sql: string): void {
    this.db.exec(sql);
    this.dirty = true;
    if (!this.inTransaction) {
      this.flush();
    }
  }

  run(sql: string, params: SqlParam[] = []): { changes: number } {
    this.db.run(sql, params);
    const changes = this.db.getRowsModified();
    this.dirty = true;
    if (!this.inTransaction) {
      this.flush();
    }
    return { changes };
  }

  get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      if (stmt.step()) {
        return stmt.getAsObject() as T;
      }
      return undefined;
    } finally {
      stmt.free();
    }
  }

  all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    const rows: T[] = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      return fn();
    }
    this.inTransaction = true;
    this.db.run('BEGIN TRANSACTION;');
    try {
      const result = fn();
      this.db.run('COMMIT;');
      this.inTransaction = false;
      this.flush();
      return result;
    } catch (err) {
      this.db.run('ROLLBACK;');
      this.inTransaction = false;
      throw err;
    }
  }

  flush(): void {
    if (!this.filePath) return;
    if (!this.dirty && fs.existsSync(this.filePath)) return;
    const data = this.db.export();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.filePath);
    this.dirty = false;
  }

  close(): void {
    this.flush();
    this.db.close();
  }
}
