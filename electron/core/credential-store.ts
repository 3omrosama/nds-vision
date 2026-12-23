import crypto from 'node:crypto';
import type { IDatabase } from '../database/types';

export interface ICredentialCipher {
  readonly method: string;
  isAvailable(): boolean;
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

export class CredentialEncryptionUnavailableError extends Error {
  constructor(
    message = 'OS-backed credential encryption (Electron safeStorage) is unavailable on this system. Persistent credential saving is disabled to prevent unrecoverable or plaintext storage. Ensure Windows DPAPI / OS keyring is available and unlocked.'
  ) {
    super(message);
    this.name = 'CredentialEncryptionUnavailableError';
  }
}

export class CredentialEncryptionMethodMismatchError extends Error {
  readonly storedMethod: string;
  readonly activeMethod: string;

  constructor(storedMethod: string, activeMethod: string) {
    super(
      `Stored credential was encrypted using "${storedMethod}", which is incompatible with the active cipher "${activeMethod}". Existing encrypted data has been preserved; re-enter and save the device password to re-encrypt it with OS secure storage.`
    );
    this.name = 'CredentialEncryptionMethodMismatchError';
    this.storedMethod = storedMethod;
    this.activeMethod = activeMethod;
  }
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
    try {
      return Boolean(this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  encrypt(plaintext: string): string {
    if (!this.isAvailable()) {
      throw new CredentialEncryptionUnavailableError();
    }
    return this.safeStorage.encryptString(plaintext).toString('base64');
  }

  decrypt(ciphertext: string): string {
    if (!this.isAvailable()) {
      throw new CredentialEncryptionUnavailableError();
    }
    const buf = Buffer.from(ciphertext, 'base64');
    return this.safeStorage.decryptString(buf);
  }
}

/**
 * Fail-closed cipher used whenever OS-backed credential encryption is unavailable.
 * Never silently falls back to an ephemeral in-memory key or plaintext.
 */
export class UnavailableCredentialCipher implements ICredentialCipher {
  readonly method = 'unavailable';

  isAvailable(): boolean {
    return false;
  }

  encrypt(_plaintext: string): string {
    throw new CredentialEncryptionUnavailableError();
  }

  decrypt(_ciphertext: string): string {
    throw new CredentialEncryptionUnavailableError();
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
 * Refuses to persist credentials when OS-backed encryption is unavailable.
 */
export class CredentialStore {
  private readonly db: IDatabase;
  private readonly cipher: ICredentialCipher;

  constructor(db: IDatabase, cipher: ICredentialCipher) {
    this.db = db;
    this.cipher = cipher;
  }

  getStatus(): { osEncryptionAvailable: boolean; method: string } {
    const available = this.cipher.isAvailable();
    return {
      osEncryptionAvailable: available,
      method: available ? this.cipher.method : 'unavailable',
    };
  }

  saveSecret(plaintext: string, existingRefId?: string | null): string {
    if (!plaintext) {
      throw new Error('Cannot save empty secret; call deleteSecret instead');
    }
    if (!this.cipher.isAvailable()) {
      throw new CredentialEncryptionUnavailableError();
    }

    // Encrypt BEFORE mutating the database so any encryption failure leaves DB untouched.
    const encryptedPayload = this.cipher.encrypt(plaintext);
    const refId = existingRefId || `cred_${crypto.randomUUID()}`;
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

    if (!this.cipher.isAvailable()) {
      throw new CredentialEncryptionUnavailableError();
    }

    // Preserve existing encrypted metadata and refuse unsafe cross-cipher decryption.
    if (row.encryption_method !== this.cipher.method) {
      throw new CredentialEncryptionMethodMismatchError(row.encryption_method, this.cipher.method);
    }

    return this.cipher.decrypt(row.encrypted_payload);
  }

  getEncryptionMethod(refId: string | null | undefined): string | null {
    if (!refId) return null;
    const row = this.db.get<{ encryption_method: string }>(
      `SELECT encryption_method FROM device_credentials WHERE ref_id = ?`,
      [refId]
    );
    return row?.encryption_method ?? null;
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
