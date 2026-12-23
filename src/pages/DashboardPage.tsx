import {
  Activity,
  AlertCircle,
  Bell,
  Camera,
  CheckCircle2,
  HardDrive,
  MonitorPlay,
  Plus,
  WifiOff,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useVmsStore } from '@/store/useVmsStore';
import { buildDemoSummary, DEMO_DEVICES } from '@/lib/demo-data';
import { formatRelativeTime } from '@/lib/utils';

export function DashboardPage() {
  const { summary, devices, settings, setActiveSection, updateSettings } = useVmsStore();
  const demoMode = Boolean(settings?.demoMode);

  const effectiveSummary = demoMode
    ? buildDemoSummary(
        summary?.encryptionStatus ?? {
          osEncryptionAvailable: true,
          method: 'electron-safe-storage',
        }
      )
    : summary;

  const effectiveDevices = demoMode ? DEMO_DEVICES : devices;

  const kpis = [
    {
      label: 'Total Devices',
      value: effectiveSummary?.totalDevices ?? 0,
      icon: HardDrive,
      accent: 'text-sky-400',
    },
    {
      label: 'Online Devices',
      value: effectiveSummary?.onlineDevices ?? 0,
      icon: CheckCircle2,
      accent: 'text-emerald-400',
    },
    {
      label: 'Offline Devices',
      value: effectiveSummary?.offlineDevices ?? 0,
      icon: WifiOff,
      accent: 'text-rose-400',
    },
    {
      label: 'Camera Channels',
      value: effectiveSummary?.totalChannels ?? 0,
      icon: Camera,
      accent: 'text-indigo-400',
    },
    {
      label: 'Active Streams',
      value: effectiveSummary?.activeStreams ?? 0,
      icon: MonitorPlay,
      accent: 'text-cyan-400',
    },
  ];

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="bg-card/90">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {kpi.label}
                  </span>
                  <Icon className={`h-4 w-4 ${kpi.accent}`} />
                </div>
                <div className="mt-2 font-mono text-2xl font-bold text-foreground">
                  {kpi.value}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Device Fleet Health */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle>Managed DVR / NVR Fleet</CardTitle>
              <CardDescription>
                Live connectivity status verified strictly by real network probes
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setActiveSection('devices')}>
                <Plus className="h-3.5 w-3.5" />
                Manage Devices
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {effectiveDevices.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border py-10 text-center">
                <HardDrive className="h-8 w-8 text-muted-foreground/50" />
                <p className="mt-2 text-xs font-medium text-foreground">
                  No DVR/NVR devices configured yet
                </p>
                <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
                  Add a real Hikvision, Tenda, ONVIF, or Generic RTSP device in Device Management,
                  or enable explicitly labeled Demo Mode to explore the UI layout.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <Button size="sm" onClick={() => setActiveSection('devices')}>
                    <Plus className="h-3.5 w-3.5" />
                    Add First Device
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void updateSettings({ demoMode: true })}
                  >
                    Preview Demo Mode
                  </Button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-border/70 rounded-md border border-border/70">
                {effectiveDevices.slice(0, 8).map((dev) => (
                  <div
                    key={dev.id}
                    className="flex items-center justify-between px-3.5 py-2.5 text-xs hover:bg-accent/30"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            dev.status === 'online'
                              ? 'bg-emerald-400'
                              : dev.status === 'offline' || dev.status === 'error'
                                ? 'bg-rose-400'
                                : 'bg-slate-500'
                          }`}
                        />
                        <span className="truncate font-medium text-foreground">{dev.name}</span>
                        <Badge variant="secondary">{dev.vendor}</Badge>
                      </div>
                      <div className="mt-0.5 pl-4 font-mono text-[11px] text-muted-foreground">
                        {dev.host} · {dev.channels.length} channel(s) · Checked{' '}
                        {formatRelativeTime(dev.lastCheckedAt)}
                      </div>
                    </div>
                    <Badge
                      variant={
                        dev.status === 'online'
                          ? 'online'
                          : dev.status === 'offline' || dev.status === 'error'
                            ? 'offline'
                            : 'muted'
                      }
                    >
                      {dev.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Events */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="flex items-center gap-1.5">
                <Bell className="h-4 w-4 text-primary" />
                Recent Events
              </CardTitle>
              <CardDescription>Persisted SQLite event stream</CardDescription>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setActiveSection('events')}>
              View All
            </Button>
          </CardHeader>
          <CardContent>
            {(effectiveSummary?.recentEvents.length ?? 0) === 0 ? (
              <div className="rounded-md border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                No events logged yet.
              </div>
            ) : (
              <div className="space-y-2">
                {effectiveSummary?.recentEvents.slice(0, 6).map((evt) => (
                  <div
                    key={evt.id}
                    className="rounded-md border border-border/70 bg-background/40 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        {evt.severity === 'warning' || evt.severity === 'error' ? (
                          <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                        ) : (
                          <Activity className="h-3.5 w-3.5 text-sky-400" />
                        )}
                        <span className="truncate">{evt.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {formatRelativeTime(evt.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                      {evt.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
