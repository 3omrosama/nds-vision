import * as React from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import type { AppSettings, StreamProfileType } from '@shared/contracts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { useVmsStore } from '@/store/useVmsStore';

export function SettingsPage() {
  const { settings, updateSettings, appVersion } = useVmsStore();
  const [draft, setDraft] = React.useState<AppSettings | null>(settings);
  const [savedNotice, setSavedNotice] = React.useState(false);

  React.useEffect(() => {
    if (settings) setDraft(settings);
  }, [settings]);

  if (!draft) {
    return <div className="text-xs text-muted-foreground">Loading settings...</div>;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings(draft);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Streaming & Connectivity Engine</CardTitle>
          <CardDescription>
            Persisted in local SQLite settings table and enforced by the VMS Core Engine
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="set-conc">Max Concurrent Streams (1–64)</Label>
            <Input
              id="set-conc"
              type="number"
              min={1}
              max={64}
              className="font-mono"
              value={draft.maxConcurrentStreams}
              onChange={(e) =>
                setDraft({ ...draft, maxConcurrentStreams: Number(e.target.value) })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="set-reconn">Reconnect Interval (seconds)</Label>
            <Input
              id="set-reconn"
              type="number"
              min={2}
              max={300}
              className="font-mono"
              value={draft.reconnectIntervalSec}
              onChange={(e) =>
                setDraft({ ...draft, reconnectIntervalSec: Number(e.target.value) })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="set-timeout">Connection Probe Timeout (ms)</Label>
            <Input
              id="set-timeout"
              type="number"
              min={1000}
              max={30000}
              className="font-mono"
              value={draft.connectionTimeoutMs}
              onChange={(e) =>
                setDraft({ ...draft, connectionTimeoutMs: Number(e.target.value) })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="set-profile">Default Live Stream Profile</Label>
            <Select
              id="set-profile"
              value={draft.defaultStreamProfile}
              onChange={(e) =>
                setDraft({ ...draft, defaultStreamProfile: e.target.value as StreamProfileType })
              }
            >
              <option value="sub">Sub Stream (lower CPU/bandwidth for grids)</option>
              <option value="main">Main Stream (full resolution)</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Storage Paths & Notifications</CardTitle>
          <CardDescription>Local directories for recordings and snapshots</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="set-rec-dir">Recordings Directory</Label>
            <Input
              id="set-rec-dir"
              className="font-mono"
              value={draft.recordingsDir}
              onChange={(e) => setDraft({ ...draft, recordingsDir: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-snap-dir">Snapshots Directory</Label>
            <Input
              id="set-snap-dir"
              className="font-mono"
              value={draft.snapshotsDir}
              onChange={(e) => setDraft({ ...draft, snapshotsDir: e.target.value })}
            />
          </div>

          <div className="flex flex-col gap-2 pt-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.desktopNotifications}
                onChange={(e) => setDraft({ ...draft, desktopNotifications: e.target.checked })}
                className="accent-primary"
              />
              <span>Enable native desktop notifications for offline & recovery events</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.demoMode}
                onChange={(e) => setDraft({ ...draft, demoMode: e.target.checked })}
                className="accent-amber-500"
              />
              <span>
                Enable <strong>Demo Mode</strong> (explicitly labeled sample dataset; isolated from
                real SQLite records)
              </span>
            </label>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <div className="font-mono text-[11px] text-muted-foreground">
          {appVersion
            ? `NDS Vision v${appVersion.version} · Electron ${appVersion.electron} · ${appVersion.platform}`
            : 'NDS Vision'}
        </div>

        <div className="flex items-center gap-3">
          {savedNotice && (
            <span className="flex items-center gap-1 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Settings saved
            </span>
          )}
          <Button type="submit">
            <Save className="h-3.5 w-3.5" />
            Save Settings
          </Button>
        </div>
      </div>
    </form>
  );
}
