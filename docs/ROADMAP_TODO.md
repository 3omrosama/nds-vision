# NDS Vision — Implementation Roadmap & TODO Tracker

## Phase 1: Foundation, Security, Database, Device Management
- [x] Architecture design & layered module layout
- [x] Project scaffolding (Electron + React 19 + TypeScript + Vite + Tailwind + Vitest + Electron Builder)
- [x] Secure Electron configuration (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP, Zod IPC validation)
- [x] Normalized SQLite database schema & migration runner (`001_initial_schema`)
- [x] OS-encrypted credential store (`safeStorage` / DPAPI) & redacting diagnostic logger
- [x] Standardized Vendor Adapter interface & Registry (`generic-rtsp`, `onvif`, `hikvision`, `tenda`)
- [x] Real connectivity testing (TCP + RTSP OPTIONS with Digest/Basic auth) without fake success
- [x] Complete Device Management module (CRUD, groups, channels, primary/secondary stream config, manual RTSP)
- [x] Dark-first SOC UI with 8 navigation sections, Dashboard KPIs, explicit Demo Mode
- [x] Phase 1 automated test suite (Database, Migrations, IPC Security, Credentials, Device Service, Adapter Registry, Mock RTSP Server)

## Phase 2: ONVIF Discovery & Channel Enumeration
- [ ] WS-Discovery UDP multicast scanner for LAN ONVIF devices
- [ ] ONVIF SOAP WS-Security UsernameToken digest authentication
- [ ] Device Information retrieval (`GetDeviceInformation`, `GetCapabilities`)
- [ ] Automatic camera channel & media profile discovery (`GetProfiles`)
- [ ] Dynamic RTSP Stream URI retrieval (`GetStreamUri`) for Main & Sub streams
- [ ] Phase 2 unit & mock ONVIF device tests

## Phase 3: Real Video Pipeline & Multi-Camera Live Monitoring
- [ ] Bundled FFmpeg engine integration (`ffmpeg-static` / configurable FFmpeg path)
- [ ] Remux-first streaming pipeline (RTSP -> fMP4 / WebSocket MSE or HLS low-latency, avoiding unnecessary transcoding)
- [ ] Multi-camera layouts (1x1, 2x2, 3x3, 4x4, 5x5, 6x6, custom) with drag-and-drop & double-click maximize
- [ ] Stream health monitor, automatic reconnection, concurrency limiter, orphan process prevention
- [ ] Mute/unmute, main/sub stream switching, full-screen monitoring
- [ ] Phase 3 video pipeline & lifecycle tests

## Phase 4: Vendor-Specific Integrations (Hikvision & Tenda)
- [ ] Hikvision ISAPI client (Digest auth, device info, analog+IP channel discovery, stream URLs)
- [ ] Tenda adapter (ONVIF + Tenda RTSP profile handling & capability probing)
- [ ] Dahua adapter extension (demonstrating zero-core-change extensibility)
- [ ] Phase 4 vendor adapter tests with mock HTTP/ISAPI servers

## Phase 5: PTZ, Playback, Events, Snapshots & Local Recording
- [ ] PTZ directional pad, zoom, presets (ONVIF PTZ + Hikvision ISAPI) — dynamically gated by capabilities
- [ ] Device recording search, timeline playback, speed control, export (ONVIF Profile G / Hikvision ISAPI)
- [ ] Real motion & device event subscriptions + desktop notifications
- [ ] Snapshot capture & local continuous/manual recording to disk with SQLite metadata
- [ ] Phase 5 integration tests

## Phase 6: Performance, Full Verification & Windows Packaging
- [ ] Memory/CPU profiling under multi-stream load
- [ ] End-to-end automated verification & security audit
- [ ] Windows NSIS installer via Electron Builder
- [ ] Final operator & developer documentation
