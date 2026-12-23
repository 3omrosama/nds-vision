import * as React from 'react';
import { Plus, Trash2, Video } from 'lucide-react';
import type { DeviceRecord } from '@shared/contracts';
import { Modal } from '@/components/ui/modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { useVmsStore } from '@/store/useVmsStore';
import { formatRelativeTime } from '@/lib/utils';

interface DeviceDetailModalProps {
  device: DeviceRecord | null;
  onClose: () => void;
  readOnly?: boolean;
}

const CAPABILITY_LABELS: Array<{ key: keyof DeviceRecord['capabilities']; label: string }> = [
  { key: 'discovery', label: 'Auto-Discovery' },
  { key: 'deviceInfo', label: 'Device Info' },
  { key: 'channelDiscovery', label: 'Channel Discovery' },
  { key: 'streamUrls', label: 'Stream URLs' },
  { key: 'ptz', label: 'PTZ Control' },
  { key: 'playback', label: 'Playback' },
  { key: 'events', label: 'Events' },
  { key: 'audio', label: 'Audio' },
  { key: 'snapshots', label: 'Snapshots' },
];

export function DeviceDetailModal({ device, onClose, readOnly }: DeviceDetailModalProps) {
  const { upsertChannel, deleteChannel } = useVmsStore();
  const [channelNumber, setChannelNumber] = React.useState(1);
  const [channelName, setChannelName] = React.useState('');
  const [mainUrl, setMainUrl] = React.useState('');
  const [subUrl, setSubUrl] = React.useState('');
  const [ptzSupported, setPtzSupported] = React.useState(false);
  const [audioSupported, setAudioSupported] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!device) return;
    const nextNum =
      device.channels.length > 0
        ? Math.max(...device.channels.map((c) => c.channelNumber)) + 1
        : 1;
    setChannelNumber(nextNum);
    setChannelName(`Camera ${nextNum}`);
    setMainUrl('');
    setSubUrl('');
    setPtzSupported(false);
    setAudioSupported(false);
    setError(null);
  }, [device?.id, device?.channels.length]);

  if (!device) return null;

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await upsertChannel({
        deviceId: device.id,
        channelNumber: Number(channelNumber),
        name: channelName.trim(),
        enabled: true,
        ptzSupported,
        audioSupported,
        mainStreamUrl: mainUrl.trim() || undefined,
        subStreamUrl: subUrl.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(device)}
      onClose={onClose}
      title={device.name}
      description={`${device.vendor.toUpperCase()} · ${device.host} · Last checked: ${formatRelativeTime(device.lastCheckedAt)}`}
      className="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Status & Hardware Snapshot */}
        <div className="grid grid-cols-3 gap-3 rounded-md border border-border bg-background/40 p-3 text-xs">
          <div>
            <div className="text-[10px] uppercase text-muted-foreground">Status</div>
            <div className="mt-1">
              <Badge
                variant={
                  device.status === 'online'
                    ? 'online'
                    : device.status === 'offline' || device.status === 'error'
                      ? 'offline'
                      : 'muted'
                }
              >
                {device.status}
              </Badge>
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-muted-foreground">Endpoints</div>
            <div className="mt-1 font-mono text-[11px]">
              HTTP:{device.httpPort} · ONVIF:{device.onvifPort} · RTSP:{device.rtspPort}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-muted-foreground">Hardware Info</div>
            <div className="mt-1 text-[11px] text-foreground/90">
              {device.deviceInfo.manufacturer || device.deviceInfo.model
                ? `${device.deviceInfo.manufacturer ?? ''} ${device.deviceInfo.model ?? ''}`.trim()
                : 'Not yet retrieved'}
            </div>
          </div>
        </div>

        {device.lastError && (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            Last connection error: {device.lastError}
          </div>
        )}

        {/* Dynamic Capability Matrix */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Implemented Capabilities (Active vs. Planned)
            </h3>
            <span className="font-mono text-[10px] text-muted-foreground">
              {Object.values(device.capabilities).filter(Boolean).length}/
              {CAPABILITY_LABELS.length} active
            </span>
          </div>
          {device.vendor !== 'generic-rtsp' && (
            <p className="mb-2 text-[11px] text-amber-300/90">
              Phase 1 connectivity status reflects TCP port reachability only — vendor
              authentication and automatic capability probing for {device.vendor.toUpperCase()} are
              planned for later phases.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {CAPABILITY_LABELS.map((cap) => {
              const supported = device.capabilities[cap.key];
              return (
                <Badge key={cap.key} variant={supported ? 'online' : 'muted'}>
                  {cap.label}: {supported ? 'Active' : 'Inactive / Planned'}
                </Badge>
              );
            })}
          </div>
        </div>

        {/* Channels & Primary/Secondary Streams */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Camera Channels & Stream Profiles ({device.channels.length})
            </h3>
          </div>

          {device.channels.length === 0 ? (
            <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
              No channels configured yet. Add a channel manually below (ONVIF auto-discovery arrives
              in Phase 2).
            </div>
          ) : (
            <div className="space-y-2">
              {device.channels.map((ch) => {
                const main = ch.streams.find((s) => s.profileType === 'main');
                const sub = ch.streams.find((s) => s.profileType === 'sub');
                return (
                  <div
                    key={ch.id}
                    className="rounded-md border border-border bg-background/50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Video className="h-3.5 w-3.5 text-primary" />
                        <span className="font-mono text-[11px] text-muted-foreground">
                          CH {String(ch.channelNumber).padStart(2, '0')}
                        </span>
                        <span className="font-medium text-foreground">{ch.name}</span>
                        {ch.ptzSupported && <Badge variant="default">PTZ</Badge>}
                        {ch.audioSupported && <Badge variant="secondary">Audio</Badge>}
                      </div>
                      {!readOnly && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-rose-400 hover:bg-rose-500/10 hover:text-rose-300"
                          onClick={() => void deleteChannel(ch.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] text-muted-foreground">
                      <div>
                        <span className="text-foreground/70">Main:</span>{' '}
                        {main?.rtspUrl || 'Not configured'}
                      </div>
                      <div>
                        <span className="text-foreground/70">Sub:</span>{' '}
                        {sub?.rtspUrl || 'Not configured'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add / Update Channel Form */}
        {!readOnly && (
          <form
            onSubmit={handleAddChannel}
            className="space-y-3 rounded-md border border-border/80 bg-muted/25 p-3.5"
          >
            <div className="text-xs font-semibold text-foreground">
              Add / Update Channel Stream Configuration
            </div>
            {error && <div className="text-xs text-rose-400">{error}</div>}
            <div className="grid grid-cols-4 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="ch-num">Channel #</Label>
                <Input
                  id="ch-num"
                  type="number"
                  min={1}
                  max={256}
                  className="font-mono"
                  value={channelNumber}
                  onChange={(e) => setChannelNumber(Number(e.target.value))}
                />
              </div>
              <div className="col-span-3 space-y-1">
                <Label htmlFor="ch-name">Channel Name</Label>
                <Input
                  id="ch-name"
                  required
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="ch-main">Primary (Main) Stream RTSP URL</Label>
                <Input
                  id="ch-main"
                  className="font-mono"
                  placeholder="rtsp://host:554/Streaming/Channels/101"
                  value={mainUrl}
                  onChange={(e) => setMainUrl(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ch-sub">Secondary (Sub) Stream RTSP URL</Label>
                <Input
                  id="ch-sub"
                  className="font-mono"
                  placeholder="rtsp://host:554/Streaming/Channels/102"
                  value={subUrl}
                  onChange={(e) => setSubUrl(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ptzSupported}
                    onChange={(e) => setPtzSupported(e.target.checked)}
                    className="accent-primary"
                  />
                  PTZ Capable
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={audioSupported}
                    onChange={(e) => setAudioSupported(e.target.checked)}
                    className="accent-primary"
                  />
                  Audio Capable
                </label>
              </div>
              <Button size="sm" type="submit" disabled={saving}>
                <Plus className="h-3.5 w-3.5" />
                Save Channel
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
