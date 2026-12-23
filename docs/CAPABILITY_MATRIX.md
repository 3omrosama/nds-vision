# NDS Vision — Vendor Capability Matrix

This document records the **actual implemented** vs. **planned** capabilities per vendor adapter. Capability flags returned by adapters at runtime are strictly `true` only when genuinely implemented; all unimplemented features remain `false` and are explicitly labeled **Planned**.

| Capability | Generic RTSP (`generic-rtsp`) | ONVIF (`onvif`) | Hikvision (`hikvision`) | Tenda (`tenda`) |
| :--- | :--- | :--- | :--- | :--- |
| **Manual Device Configuration** | Implemented (Phase 1) | Implemented (Phase 1) | Implemented (Phase 1) | Implemented (Phase 1) |
| **Connectivity Verification** | Implemented (Phase 1 — real TCP + RTSP `OPTIONS` with Basic & Digest `MD5`/`SHA-256`/`qop=auth` support) | **TCP Port Reachability Only** (Phase 1; ONVIF SOAP auth **Planned: Phase 2**) | **TCP Port Reachability Only** (Phase 1; ISAPI auth **Planned: Phase 4**) | **TCP Port Reachability Only** (Phase 1; vendor auth **Planned: Phase 4**) |
| **`discovery` (LAN Auto-Discovery)** | `false` (Not applicable) | `false` (**Planned: Phase 2** — WS-Discovery) | `false` (**Planned: Phase 2/4** — ONVIF + SADP) | `false` (**Planned: Phase 2/4** — ONVIF) |
| **`deviceInfo` (Hardware/Firmware)** | `false` (Optional RTSP `Server` header only) | `false` (**Planned: Phase 2** — `GetDeviceInformation`) | `false` (**Planned: Phase 4** — `/ISAPI/System/deviceInfo`) | `false` (**Planned: Phase 4**) |
| **`channelDiscovery` (Auto Channels)** | `false` (Manual channel config in Phase 1) | `false` (**Planned: Phase 2** — `GetProfiles`) | `false` (**Planned: Phase 4** — ISAPI channels) | `false` (**Planned: Phase 4**) |
| **`streamUrls` (Main/Sub URLs)** | `true` (Phase 1 — user-configured manual RTSP URLs) | `false` (**Planned: Phase 2** — `GetStreamUri`) | `false` (**Planned: Phase 4** — ISAPI stream paths) | `false` (**Planned: Phase 4**) |
| **Live Video Streaming (FFmpeg)** | **Planned: Phase 3** | **Planned: Phase 3** | **Planned: Phase 3** | **Planned: Phase 3** |
| **`ptz` (Pan/Tilt/Zoom & Presets)** | `false` (Unsupported) | `false` (**Planned: Phase 5** — ONVIF PTZ) | `false` (**Planned: Phase 5** — ISAPI PTZ) | `false` (**Planned: Phase 5** — model dependent) |
| **`playback` (Search & Export)** | `false` (Unsupported) | `false` (**Planned: Phase 5** — ONVIF Profile G) | `false` (**Planned: Phase 5** — ISAPI ContentMgmt) | `false` (**Planned: Phase 5** — model dependent) |
| **`events` (Motion & Device Alerts)** | `false` (Connectivity/config events only) | `false` (**Planned: Phase 5** — PullPoint) | `false` (**Planned: Phase 5** — ISAPI alertStream) | `false` (**Planned: Phase 5** — model dependent) |
| **`audio` (Stream Audio Control)** | `false` (**Planned: Phase 3**) | `false` (**Planned: Phase 3**) | `false` (**Planned: Phase 3**) | `false` (**Planned: Phase 3**) |
| **`snapshots` (Frame / Image Capture)** | `false` (**Planned: Phase 3/5**) | `false` (**Planned: Phase 5** — `GetSnapshotUri`) | `false` (**Planned: Phase 5** — ISAPI picture) | `false` (**Planned: Phase 5**) |

## Important Verification & Hardware-Dependent Limitations

- **TCP Reachability vs. Vendor Authentication**: In Phase 1, a successful connectivity probe on an ONVIF, Hikvision, or Tenda device verifies only that the configured TCP port accepted a connection (`probeType: "tcp_only"`, `authenticated: false`). It does **not** confirm valid ONVIF SOAP, Hikvision ISAPI, or Tenda credentials.
- **RTSP Interoperability Scope**: Phase 1 RTSP `OPTIONS`, Basic, and Digest (`qop=auth`, `MD5`/`SHA-256`, `opaque`) authentication have been tested against local automated mock RTSP servers (`127.0.0.1`). Complete interoperability across physical multi-vendor DVRs/NVRs requires testing against real hardware firmware variants in subsequent phases.
- **ONVIF & Tenda Firmware Variance**: Not all DVRs/NVRs enable ONVIF by default, and RTSP URI templates vary across models and firmware versions; Generic RTSP manual configuration remains available as a universal fallback.
