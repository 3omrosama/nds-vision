import crypto from 'node:crypto';
import type { IDatabase } from '../database/types';

export interface ICredentialCipher {
  readonly method: string;
  isAvailable(): boolean;
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/**
 * Production cipher powered by Electron safeStorage (Windows DPAPI / macOS Keychain / Linux libsecret).
 */
export class ElectronSafeStorageCipher implements ICredentialCipher {
  readonly method = 'electron-safe-storage';
  private readonly safeStorage: {
    isEncryptionAvailable: () => boolean;
    encryptString: (plainText: string) => Buffer;
    decryptString: (encrypted: Buffer) => string;
  };

  constructor(safeStorage: {
    isEncryptionAvailable: () => boolean;
    encryptString: (plainText: string) => Buffer;
    decryptString: (encrypted: Buffer) => string;
  }) {
    this.safeStorage = safeStorage;
  }

  isAvailable(): boolean {
    return this.safeStorage.isEncryptionAvailable();
  }

  encrypt(plaintext: string): string {
    if (!this.isAvailable()) {
      throw new Error('OS credential encryption (Electron safeStorage) is not available');
    }
    return this.safeStorage.encryptString(plaintext).toString('base64');
  }

  decrypt(ciphertext: string): string {
    if (!this.isAvailable()) {
      throw new Error('OS credential encryption (Electron safeStorage) is not available');
    }
    const buf = Buffer.from(ciphertext, 'base64');
    return this.safeStorage.decryptString(buf);
  }
}

/**
 * Authenticated AES-256-GCM cipher for headless Node environments & automated tests
 * where Electron's safeStorage binding does not exist. Never stores plaintext.
 */
export class AesGcmCipher implements ICredentialCipher {
  readonly method = 'aes-256-gcm';
  private readonly key: Buffer;

  constructor(keyMaterial?: Buffer) {
    this.key = keyMaterial ?? crypto.randomBytes(32);
    if (this.key.length !== 32) {
      throw new Error('AES-256-GCM key must be 32 bytes');
    }
  }

  isAvailable(): boolean {
    return true;
  }

  encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]).toString('base64');
  }

  decrypt(ciphertext: string): string {
    const raw = Buffer.from(ciphertext, 'base64');
    if (raw.length < 28) {
      throw new Error('Invalid encrypted credential payload');
    }
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  }
}

interface CredentialRow {
  ref_id: string;
  encrypted_payload: string;
  encryption_method: string;
}

/**
 * Stores encrypted credentials in SQLite's device_credentials table referenced by opaque UUID.
 * Plaintext passwords never touch disk or leave the main process.
 */
export class CredentialStore {
  private readonly db: IDatabase;
  private readonly cipher: ICredentialCipher;

  constructor(db: IDatabase, cipher: ICredentialCipher) {
    this.db = db;
    this.cipher = cipher;
  }

  getStatus(): { osEncryptionAvailable: boolean; method: string } {
    return {
      osEncryptionAvailable: this.cipher.isAvailable(),
      method: this.cipher.method,
    };
  }

  saveSecret(plaintext: string, existingRefId?: string | null): string {
    if (!plaintext) {
      throw new Error('Cannot save empty secret; call deleteSecret instead');
    }
    const refId = existingRefId || `cred_${crypto.randomUUID()}`;
    const encryptedPayload = this.cipher.encrypt(plaintext);
    const now = new Date().toISOString();

    this.db.run(
      `INSERT INTO device_credentials (ref_id, encrypted_payload, encryption_method, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ref_id) DO UPDATE SET
         encrypted_payload = excluded.encrypted_payload,
         encryption_method = excluded.encryption_method,
         updated_at = excluded.updated_at`,
      [refId, encryptedPayload, this.cipher.method, now, now]
    );

    return refId;
  }

  getSecret(refId: string | null | undefined): string | null {
    if (!refId) return null;
    const row = this.db.get<CredentialRow>(
      `SELECT ref_id, encrypted_payload, encryption_method FROM device_credentials WHERE ref_id = ?`,
      [refId]
    );
    if (!row) return null;
    return this.cipher.decrypt(row.encrypted_payload);
  }

  hasSecret(refId: string | null | undefined): boolean {
    if (!refId) return false;
    const row = this.db.get<{ count: number }>(
      `SELECT COUNT(1) AS count FROM device_credentials WHERE ref_id = ?`,
      [refId]
    );
    return (row?.count ?? 0) > 0;
  }

  deleteSecret(refId: string | null | undefined): void {
    if (!refId) return;
    this.db.run(`DELETE FROM device_credentials WHERE ref_id = ?`, [refId]);
  }
}
