import * as React from 'react';
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useVmsStore } from '@/store/useVmsStore';
import { DEMO_DEVICES, DEMO_EVENTS } from '@/lib/demo-data';

const SECTION_TITLES: Record<string, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Operations Dashboard',
    subtitle: 'Real-time device telemetry, channel inventory, and system alerts',
  },
  'live-view': {
    title: 'Live Video Monitoring',
    subtitle: 'Multi-camera surveillance matrix (FFmpeg streaming pipeline activates in Phase 3)',
  },
  devices: {
    title: 'Device Management',
    subtitle: 'Manage multi-vendor DVRs, NVRs, IP cameras, credentials, and channel streams',
  },
  'camera-groups': {
    title: 'Camera Groups',
    subtitle: 'Organize devices and channels by site, branch, or security zone',
  },
  playback: {
    title: 'Recording Playback',
    subtitle: 'Search, review, and export device recordings (ONVIF Profile G / Vendor APIs in Phase 5)',
  },
  events: {
    title: 'Event & Alert History',
    subtitle: 'Connectivity changes, configuration audit log, and security events',
  },
  recordings: {
    title: 'Local & Exported Recordings',
    subtitle: 'Indexed local recordings and snapshot archive metadata',
  },
  settings: {
    title: 'System Settings',
    subtitle: 'Stream concurrency limits, timeouts, storage paths, and Demo Mode',
  },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    activeSection,
    setActiveSection,
    devices,
    summary,
    settings,
    error,
    clearError,
    refreshAll,
  } = useVmsStore();

  const demoMode = Boolean(settings?.demoMode);
  const header = SECTION_TITLES[activeSection] ?? SECTION_TITLES.dashboard;

  const effectiveDeviceCount = demoMode ? DEMO_DEVICES.length : devices.length;
  const effectiveOnlineCount = demoMode
    ? DEMO_DEVICES.filter((d) => d.status === 'online').length
    : devices.filter((d) => d.status === 'online').length;
  const effectiveUnack = demoMode
    ? DEMO_EVENTS.filter((e) => !e.acknowledged).length
    : (summary?.unacknowledgedEvents ?? 0);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar
        active={activeSection}
        onSelect={setActiveSection}
        unacknowledgedEvents={effectiveUnack}
        deviceCount={effectiveDeviceCount}
        onlineCount={effectiveOnlineCount}
        demoMode={demoMode}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {demoMode && (
          <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-5 py-1.5 text-xs text-amber-200">
            <span className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              DEMO MODE ENABLED — Showing sample surveillance preview data. Your real SQLite
              database is untouched.
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-6 border-amber-500/40 text-amber-200 hover:bg-amber-500/20"
              onClick={() => useVmsStore.getState().updateSettings({ demoMode: false })}
            >
              Exit Demo Mode
            </Button>
          </div>
        )}

        {/* Top SOC Status Bar */}
        <header className="flex shrink-0 items-center justify-between border-b border-border bg-[#0c121c] px-5 py-3">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              {header.title}
            </h1>
            <p className="text-[11px] text-muted-foreground">{header.subtitle}</p>
          </div>

          <div className="flex items-center gap-2.5">
            {summary?.encryptionStatus && (
              <Badge
                variant={summary.encryptionStatus.osEncryptionAvailable ? 'online' : 'warning'}
                title={`Credential encryption: ${summary.encryptionStatus.method}`}
              >
                <Lock className="h-3 w-3" />
                {summary.encryptionStatus.method === 'electron-safe-storage'
                  ? 'OS DPAPI Encrypted'
                  : 'Encrypted Vault'}
              </Badge>
            )}
            <Button size="sm" variant="outline" onClick={() => void refreshAll()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </header>

        {error && (
          <div className="flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-5 py-2 text-xs text-rose-200">
            <span>{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="text-rose-300 underline hover:text-rose-100"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-5">{children}</main>
      </div>
    </div>
  );
}
