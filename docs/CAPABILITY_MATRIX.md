# NDS Vision — Vendor Capability Matrix

This document records the actual implemented vs. planned capabilities per vendor adapter. No capability is reported as supported until genuinely implemented and verified.

| Capability | Generic RTSP (`generic-rtsp`) | ONVIF (`onvif`) | Hikvision (`hikvision`) | Tenda (`tenda`) |
| :--- | :--- | :--- | :--- | :--- |
| **Manual Device Add** | Implemented (Phase 1) | Implemented (Phase 1) | Implemented (Phase 1) | Implemented (Phase 1) |
| **TCP / Protocol Connectivity Test** | Implemented (Phase 1 — real TCP + RTSP OPTIONS probe) | Basic TCP probe (Phase 1); ONVIF GetSystemDateAndTime (Phase 2) | Basic TCP probe (Phase 1); ISAPI auth probe (Phase 4) | Basic TCP probe (Phase 1); Tenda/ONVIF probe (Phase 4) |
| **LAN Auto-Discovery (WS-Discovery)** | Not Applicable | Planned (Phase 2) | Planned (Phase 2/4 — ONVIF + SADP) | Planned (Phase 2/4 — ONVIF) |
| **Device Info Retrieval** | Manual / RTSP Server header | Planned (Phase 2 — GetDeviceInformation) | Planned (Phase 4 — ISAPI `/ISAPI/System/deviceInfo`) | Planned (Phase 4) |
| **Automatic Channel Discovery** | Manual channel config (Phase 1) | Planned (Phase 2 — Media Profiles) | Planned (Phase 4 — ISAPI channels) | Planned (Phase 4) |
| **Stream URL Retrieval (Main/Sub)** | Implemented (Phase 1 — configured RTSP URLs) | Planned (Phase 2 — GetStreamUri) | Planned (Phase 4 — ISAPI / standard paths) | Planned (Phase 4) |
| **Live Video Streaming (FFmpeg)** | Planned (Phase 3) | Planned (Phase 3) | Planned (Phase 3) | Planned (Phase 3) |
| **PTZ Control & Presets** | Unsupported | Planned (Phase 5 — ONVIF PTZ) | Planned (Phase 5 — ISAPI PTZ) | Planned (Phase 5 — if supported by model) |
| **Device Playback & Export** | Unsupported | Planned (Phase 5 — ONVIF Profile G) | Planned (Phase 5 — ISAPI ContentMgmt) | Planned (Phase 5 — model dependent) |
| **Motion & Device Events** | Connection/stream events only | Planned (Phase 5 — PullPoint / BaseNotification) | Planned (Phase 5 — ISAPI alertStream) | Planned (Phase 5 — model dependent) |
| **Snapshot Capture** | Planned (Phase 3/5 — FFmpeg frame grab) | Planned (Phase 5 — GetSnapshotUri / FFmpeg) | Planned (Phase 5 — ISAPI picture) | Planned (Phase 5) |

## Hardware-Dependent Notes

- **ONVIF Support**: Not all DVR/NVR models enable ONVIF by default; some require enabling ONVIF users separately in the device web UI.
- **RTSP Formats**: RTSP paths vary widely across models and firmware versions; never assume a single URI template works across vendors.
- **Tenda Devices**: Consumer Tenda cameras/NVRs vary in ONVIF Profile S/T and RTSP availability depending on firmware; fallback to Generic RTSP is always supported.
