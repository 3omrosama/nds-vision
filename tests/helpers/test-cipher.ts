import crypto from 'node:crypto';
import { ElectronSafeStorageCipher } from '../../electron/core/credential-store';

/**
 * Deterministic test double for Electron's OS-backed safeStorage API.
 * Uses a caller-supplied persistent 32-byte key to simulate OS DPAPI/Keychain
 * surviving application restarts inside Node/Vitest without introducing any
 * production fallback cipher.
 */
export function createMockSafeStorage(options?: {
  available?: boolean;
  osKey?: Buffer;
}) {
  let available = options?.available ?? true;
  const key = options?.osKey ?? Buffer.alloc(32, 0x42);

  return {
    setAvailable(next: boolean) {
      available = next;
    },
    isEncryptionAvailable(): boolean {
      return available;
    },
    encryptString(plainText: string): Buffer {
      if (!available) throw new Error('Mock safeStorage unavailable');
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]);
    },
    decryptString(encrypted: Buffer): string {
      if (!available) throw new Error('Mock safeStorage unavailable');
      const iv = encrypted.subarray(0, 12);
      const tag = encrypted.subarray(12, 28);
      const enc = encrypted.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    },
  };
}

export function createTestSafeStorageCipher(options?: {
  available?: boolean;
  osKey?: Buffer;
}): ElectronSafeStorageCipher {
  return new ElectronSafeStorageCipher(createMockSafeStorage(options));
}
