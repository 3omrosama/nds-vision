import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface IpcFrameLike {
  url: string;
  parent?: unknown | null;
  routingId?: number;
}

export interface IpcWebContentsLike {
  id: number;
  mainFrame?: IpcFrameLike | null;
}

export interface IpcEventLike {
  sender?: IpcWebContentsLike | null;
  senderFrame?: IpcFrameLike | null;
}

export interface IpcOriginPolicy {
  isDev: boolean;
  devServerUrl: string;
  expectedIndexHtmlPath: string;
  getMainWebContents: () => IpcWebContentsLike | null;
  platform?: NodeJS.Platform;
}

export interface OriginValidationResult {
  allowed: boolean;
  reason?: string;
}

function normalizeFsPath(filePath: string, platform: NodeJS.Platform): string {
  const resolved = path.resolve(filePath);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Validates whether a URL is the exact trusted renderer entry URL for the current runtime mode.
 * - Dev mode: exact origin match against the configured local Vite dev server (e.g. http://127.0.0.1:5173).
 * - Production mode: exact local file:// match against the packaged dist/index.html path ONLY.
 *   Rejects arbitrary file:// paths, UNC/remote file:// hosts, http(s)://, data:, javascript:, etc.
 */
export function isTrustedAppUrl(
  candidateUrl: string,
  policy: Pick<IpcOriginPolicy, 'isDev' | 'devServerUrl' | 'expectedIndexHtmlPath' | 'platform'>
): OriginValidationResult {
  if (!candidateUrl || typeof candidateUrl !== 'string') {
    return { allowed: false, reason: 'Missing sender URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return { allowed: false, reason: 'Malformed sender URL' };
  }

  if (policy.isDev) {
    let expectedDev: URL;
    try {
      expectedDev = new URL(policy.devServerUrl);
    } catch {
      return { allowed: false, reason: 'Invalid dev server policy URL' };
    }

    if (parsed.protocol !== expectedDev.protocol || parsed.origin !== expectedDev.origin) {
      return {
        allowed: false,
        reason: `Untrusted dev origin "${parsed.origin}"; expected "${expectedDev.origin}"`,
      };
    }

    return { allowed: true };
  }

  // Production mode: must be local file:// matching the exact packaged dist/index.html path.
  if (parsed.protocol !== 'file:') {
    return {
      allowed: false,
      reason: `Untrusted protocol "${parsed.protocol}" in production mode`,
    };
  }

  // Reject remote/UNC file:// hosts (e.g. file://attacker.example/share/index.html)
  if (parsed.hostname && parsed.hostname.toLowerCase() !== 'localhost') {
    return {
      allowed: false,
      reason: `Untrusted remote file host "${parsed.hostname}"`,
    };
  }

  const platform = policy.platform ?? process.platform;
  let actualPath: string;
  try {
    actualPath = fileURLToPath(parsed);
  } catch {
    return { allowed: false, reason: 'Unable to resolve file URL to local filesystem path' };
  }

  const normalizedActual = normalizeFsPath(actualPath, platform);
  const normalizedExpected = normalizeFsPath(policy.expectedIndexHtmlPath, platform);

  if (normalizedActual !== normalizedExpected) {
    return {
      allowed: false,
      reason: 'File URL does not match the packaged application index.html',
    };
  }

  return { allowed: true };
}

/**
 * Strictly validates an Electron IPC invoke event:
 * 1. Sender WebContents must exist and match the main application BrowserWindow.
 * 2. Sender frame must exist and be the top-level main frame (rejects child iframes).
 * 3. Sender frame URL must pass strict mode-specific URL verification.
 */
export function validateIpcSender(
  event: IpcEventLike,
  policy: IpcOriginPolicy
): OriginValidationResult {
  const mainWebContents = policy.getMainWebContents();
  if (!mainWebContents) {
    return { allowed: false, reason: 'Main application window is not available' };
  }

  if (!event.sender || event.sender.id !== mainWebContents.id) {
    return { allowed: false, reason: 'IPC sender does not match main application window' };
  }

  const frame = event.senderFrame;
  if (!frame) {
    return { allowed: false, reason: 'Missing IPC senderFrame' };
  }

  // Reject any child iframe (parent !== null/undefined)
  if (frame.parent !== null && frame.parent !== undefined) {
    return { allowed: false, reason: 'IPC calls from child frames are forbidden' };
  }

  // If Electron exposes sender.mainFrame, verify exact frame identity
  if (event.sender.mainFrame && frame !== event.sender.mainFrame) {
    return { allowed: false, reason: 'IPC senderFrame is not the main frame' };
  }

  return isTrustedAppUrl(frame.url, policy);
}
