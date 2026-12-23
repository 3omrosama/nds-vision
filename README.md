# NDS Vision — Multi-Vendor Desktop Video Management System

NDS Vision is a production-oriented, multi-vendor desktop Video Management System (VMS) built with **Electron**, **React 19**, **TypeScript**, **Tailwind CSS**, **Zustand**, **SQLite**, **ONVIF**, **RTSP**, and **FFmpeg**.

## Architecture Highlights

- **8-Layer Modular Architecture**: Desktop Shell (`electron/main.ts`), Presentation (`src/`), VMS Core Engine (`electron/core/`), Device Management (`electron/devices/`), Vendor Integration (`electron/vendors/`), Video Streaming Engine (`electron/streaming/`), SQLite Database (`electron/database/`), and Event & Notification Engine (`electron/events/`).
- **Hardened Electron Security**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, whitelisted IPC channels, and Zod runtime payload validation.
- **Encrypted Credentials at Rest**: Device passwords are encrypted using OS DPAPI via Electron `safeStorage` and automatically redacted from diagnostic logs.
- **Extensible Vendor Adapter Framework**: Standardized `IVendorAdapter` interface with independent adapters for ONVIF, Generic RTSP, Hikvision, and Tenda (extensible to Dahua and other vendors without changing VMS core).

## Development Commands

```powershell
# Install dependencies
npm.cmd install

# Run automated test suite (Vitest)
npm.cmd test

# Type-check renderer & Electron main process
npm.cmd run typecheck

# Build production renderer + Electron main bundles
npm.cmd run build

# Launch desktop app in development mode
npm.cmd run dev

# Build Windows NSIS installer
npm.cmd run package:win
```

## Documentation

- [System Architecture](docs/ARCHITECTURE.md)
- [Vendor Capability Matrix](docs/CAPABILITY_MATRIX.md)
- [Implementation Roadmap & TODO](docs/ROADMAP_TODO.md)
