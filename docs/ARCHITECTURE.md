# NDS Vision — System Architecture

## Overview

**NDS Vision** is a multi-vendor desktop Video Management System (VMS) built on Electron, React 19, TypeScript, SQLite, FFmpeg, ONVIF, and RTSP. Its architecture enforces strict separation of concerns across eight independent layers so new DVR/NVR vendors, streaming transports, and UI modules can be added without modifying the core VMS engine.

## Layered Architecture

```
+-----------------------------------------------------------------------+
| Layer B: Presentation Layer (React 19 + TS + Tailwind + Zustand)      |
|  - Zero Node.js access (nodeIntegration: false, contextIsolation: true)|
|  - Communicates exclusively via typed window.ndsVision preload API     |
+-----------------------------------+-----------------------------------+
                                    | Validated IPC (Zod schemas)
+-----------------------------------v-----------------------------------+
| Layer A: Desktop Application Layer (Electron Main + Preload)          |
|  - Window lifecycle, CSP, single-instance lock, graceful shutdown     |
|  - IPC channel whitelist & runtime payload validation                 |
+-----------------------------------+-----------------------------------+
                                    |
+-----------------------------------v-----------------------------------+
| Layer C: VMS Core Engine                                              |
|  - VmsEngine orchestrator                                             |
|  - CredentialStore (OS DPAPI via Electron safeStorage)                |
|  - Structured Logger (automatic secret & URI credential redaction)    |
+-------+-------------------+-------------------+-------------------+---+
        |                   |                   |                   |
+-------v-------+   +-------v-------+   +-------v-------+   +-------v-------+
| Layer D:      |   | Layer E:      |   | Layer F:      |   | Layer H:      |
| Device Mgmt   |-->| Vendor        |   | Video         |   | Event &       |
| Layer         |   | Integration   |   | Streaming     |   | Notification  |
| - Device CRUD |   | Layer         |   | Engine        |   | Engine        |
| - Groups      |   | - Adapter Reg |   | - Concurrency |   | - Event Bus   |
| - Channels    |   | - ONVIF       |   | - FFmpeg Mgmt |   | - Alerts      |
| - Stream Cfg  |   | - GenericRTSP |   | - Health/Reconn|  | - Desktop Notif|
+-------+-------+   | - Hikvision   |   +---------------+   +-------+-------+
        |           | - Tenda       |                               |
        |           +---------------+                               |
+-------v-----------------------------------------------------------v---+
| Layer G: Database Layer (SQLite + Forward-Only Migrations)            |
|  - Normalized tables: devices, device_credentials, camera_channels,   |
|    camera_groups, stream_configs, favorites, app_settings, events,    |
|    recordings                                                         |
+-----------------------------------------------------------------------+
```

## Security Model

1. **Process Isolation**:
   - `contextIsolation: true`
   - `nodeIntegration: false`
   - `sandbox: true` on renderer `BrowserWindow`
   - `webSecurity: true`, navigation & `setWindowOpenHandler` restricted
   - Strict Content Security Policy (CSP) header blocking untrusted remote scripts
2. **IPC Boundary**:
   - Only explicitly enumerated channels in `electron/ipc/channels.ts` are registered.
   - Every IPC payload is validated in the main process using Zod (`electron/ipc/validators.ts`) before touching any service or database.
   - Renderer never receives raw encrypted blobs or plaintext device passwords (passwords are write-only from UI; UI only sees `hasCredentials: boolean`).
3. **Credentials at Rest**:
   - Passwords are encrypted using Electron `safeStorage` (Windows DPAPI) and stored in `device_credentials` referenced by `devices.credential_ref`.
   - Plaintext passwords are never persisted to SQLite, localStorage, or log files.
   - Log entries pass through a recursive redaction filter stripping password fields and embedded credentials in RTSP/HTTP URLs.

## Extensibility (Vendor Adapter Pattern)

Every vendor integration implements `IVendorAdapter` (`electron/vendors/types.ts`) and registers itself with `VendorAdapterRegistry`. Each adapter declares a `VendorCapabilities` manifest (`discovery`, `deviceInfo`, `channelDiscovery`, `streamUrls`, `ptz`, `playback`, `events`, `audio`, `snapshots`) and dynamically probes per-device capabilities upon connection. The UI and Core Engine inspect capability flags rather than hardcoding vendor assumptions.
