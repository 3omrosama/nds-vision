import path from 'node:path';
import { app, BrowserWindow, ipcMain, Notification, safeStorage, session } from 'electron';
import {
  ElectronSafeStorageCipher,
  UnavailableCredentialCipher,
} from './core/credential-store';
import { Logger } from './core/logger';
import { VmsEngine } from './core/vms-engine';
import { SqliteClient } from './database/sqlite-client';
import { registerIpcHandlers } from './ipc/handlers';
import { isTrustedAppUrl, type IpcOriginPolicy } from './ipc/origin-validator';

const logger = new Logger('ElectronMain');

let mainWindow: BrowserWindow | null = null;
let vmsEngine: VmsEngine | null = null;
let isShuttingDown = false;

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL) || !app.isPackaged;
const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
const expectedIndexHtmlPath = path.resolve(__dirname, '../../dist/index.html');

function createOriginPolicy(): IpcOriginPolicy {
  return {
    isDev,
    devServerUrl,
    expectedIndexHtmlPath,
    getMainWebContents: () => mainWindow?.webContents ?? null,
  };
}

function configureSecurityHeaders(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = isDev
      ? "default-src 'self'; script-src 'self' 'unsafe-inline' http://127.0.0.1:5173; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:*"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:*";

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

function createMainWindow(): BrowserWindow {
  const originPolicy = createOriginPolicy();

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#090d14',
    title: 'NDS Vision — Video Management System',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Block untrusted external window popups and navigations
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const check = isTrustedAppUrl(targetUrl, originPolicy);
    if (!check.allowed) {
      logger.warn('Blocked navigation to untrusted URL', {
        targetUrl,
        reason: check.reason,
      });
      event.preventDefault();
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  if (isDev) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(expectedIndexHtmlPath);
  }

  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

async function bootstrapVmsEngine(): Promise<VmsEngine> {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'nds-vision.sqlite');
  logger.info('Opening SQLite database', { dbPath });

  const db = await SqliteClient.open(dbPath);

  const safeStorageCipher = new ElectronSafeStorageCipher(safeStorage);
  const cipher = safeStorageCipher.isAvailable()
    ? safeStorageCipher
    : (() => {
        logger.error(
          'OS-backed credential encryption (Electron safeStorage) is unavailable. Persistent credential saving is disabled.'
        );
        return new UnavailableCredentialCipher();
      })();

  const engine = new VmsEngine({
    db,
    cipher,
    baseDataDir: userDataDir,
    logger,
    notifyDesktop: (title, body) => {
      if (Notification.isSupported()) {
        new Notification({ title: `NDS Vision — ${title}`, body }).show();
      }
    },
  });

  registerIpcHandlers(
    ipcMain,
    engine,
    {
      version: app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron,
    },
    createOriginPolicy()
  );

  return engine;
}

async function gracefulShutdown(): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (vmsEngine) {
    await vmsEngine.shutdown();
    vmsEngine = null;
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(async () => {
      configureSecurityHeaders();
      vmsEngine = await bootstrapVmsEngine();
      mainWindow = createMainWindow();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          mainWindow = createMainWindow();
        }
      });
    })
    .catch((err) => {
      logger.error('Failed to bootstrap NDS Vision', {
        error: err instanceof Error ? err.message : String(err),
      });
      app.exit(1);
    });

  app.on('before-quit', (event) => {
    if (vmsEngine && !isShuttingDown) {
      event.preventDefault();
      void gracefulShutdown().finally(() => {
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
