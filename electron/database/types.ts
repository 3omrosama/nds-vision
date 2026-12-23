export type SqlParam = string | number | null | Uint8Array;

export interface IDatabase {
  exec(sql: string): void;
  run(sql: string, params?: SqlParam[]): { changes: number };
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  transaction<T>(fn: () => T): T;
  flush(): void;
  close(): void;
}

export interface Migration {
  version: number;
  name: string;
  up: (db: IDatabase) => void;
}
