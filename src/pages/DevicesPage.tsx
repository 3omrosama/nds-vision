import * as React from 'react';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Lock,
  PlugZap,
  Plus,
  Radar,
  Search,
  Settings2,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { ConnectivityTestResult, DeviceRecord } from '@shared/contracts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { DeviceFormDialog } from '@/components/devices/DeviceFormDialog';
import { DeviceDetailModal } from '@/components/devices/DeviceDetailModal';
import { useVmsStore } from '@/store/useVmsStore';
import { DEMO_DEVICES, DEMO_GROUPS } from '@/lib/demo-data';
import { formatRelativeTime } from '@/lib/utils';

export function DevicesPage() {
  const {
    devices,
    groups,
    vendors,
    settings,
    testingDeviceIds,
    deleteDevice,
    testDeviceConnection,
  } = useVmsStore();

  const demoMode = Boolean(settings?.demoMode);
  const displayedDevices = demoMode ? DEMO_DEVICES : devices;
  const displayedGroups = demoMode ? DEMO_GROUPS : groups;

  const [search, setSearch] = React.useState('');
  const [groupFilter, setGroupFilter] = React.useState('');
  const [vendorFilter, setVendorFilter] = React.useState('');

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingDevice, setEditingDevice] = React.useState<DeviceRecord | null>(null);
  const [detailDeviceId, setDetailDeviceId] = React.useState<string | null>(null);
  const [lastProbeBanner, setLastProbeBanner] = React.useState<ConnectivityTestResult | null>(null);
  const [onvifBanner, setOnvifBanner] = React.useState(false);

  const groupMap = React.useMemo(
    () => new Map(displayedGroups.map((g) => [g.id, g.name])),
    [displayedGroups]
  );

  const filteredDevices = displayedDevices.filter((dev) => {
    if (groupFilter && dev.groupId !== groupFilter) return false;
    if (vendorFilter && dev.vendor !== vendorFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        dev.name.toLowerCase().includes(q) ||
        dev.host.toLowerCase().includes(q) ||
        dev.vendor.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const detailDevice =
    displayedDevices.find((d) => d.id === detailDeviceId) ?? null;

  const handleTest = async (device: DeviceRecord) => {
    if (demoMode) return;
    const result = await testDeviceConnection(device.id);
    setLastProbeBanner(result);
  };

  const handleDelete = async (device: DeviceRecord) => {
    if (demoMode) return;
    if (!window.confirm(`Delete "${device.name}" (${device.host}) and all its channels and encrypted credentials?`)) {
      return;
    }
    await deleteDevice(device.id);
  };

  return (
    <div className="space-y-4">
      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Search name, IP, vendor..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <Select
            className="w-44"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
          >
            <option value="">All Groups</option>
            {displayedGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>

          <Select
            className="w-40"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
          >
            <option value="">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.displayName}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setOnvifBanner((prev) => !prev)}
            title="LAN ONVIF WS-Discovery arrives in Phase 2"
          >
            <Radar className="h-3.5 w-3.5" />
            Discover ONVIF
          </Button>
          <Button
            disabled={demoMode}
            onClick={() => {
              setEditingDevice(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Device
          </Button>
        </div>
      </div>

      {onvifBanner && (
        <div className="rounded-md border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span className="font-semibold">Phase 2 Module — ONVIF WS-Discovery:</span> Automated UDP
          multicast LAN discovery, SOAP authentication, and automatic channel enumeration are
          scheduled for Phase 2. In Phase 1, you can add ONVIF, Hikvision, Tenda, or Generic RTSP
          devices manually and run real connectivity probes.
        </div>
      )}

      {lastProbeBanner && (
        <div
          className={`flex items-center justify-between rounded-md border px-4 py-2.5 text-xs ${
            lastProbeBanner.reachable
              ? lastProbeBanner.probeType === 'tcp_only'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {lastProbeBanner.reachable ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>
              <strong>{lastProbeBanner.protocol}</strong>: {lastProbeBanner.message}
              {lastProbeBanner.latencyMs !== null ? ` (${lastProbeBanner.latencyMs}ms)` : ''}
            </span>
          </span>
          <button
            type="button"
            className="text-xs underline opacity-80 hover:opacity-100"
            onClick={() => setLastProbeBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* High-density Device Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Device Name</th>
                  <th className="px-4 py-2.5">Vendor</th>
                  <th className="px-4 py-2.5">Address & Ports</th>
                  <th className="px-4 py-2.5">Group</th>
                  <th className="px-4 py-2.5">Channels</th>
                  <th className="px-4 py-2.5">Last Checked</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredDevices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                      {displayedDevices.length === 0
                        ? 'No devices configured yet. Click "Add Device" to register a DVR, NVR, or RTSP camera.'
                        : 'No devices match the current filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredDevices.map((dev) => {
                    const isTesting = Boolean(testingDeviceIds[dev.id]);
                    return (
                      <tr key={dev.id} className="hover:bg-accent/25">
                        <td className="px-4 py-2.5">
                          <div className="flex flex-col items-start gap-1">
                            <Badge
                              variant={
                                dev.status === 'online'
                                  ? 'online'
                                  : dev.status === 'offline' || dev.status === 'error'
                                    ? 'offline'
                                    : 'muted'
                              }
                            >
                              {dev.status === 'online' && dev.vendor !== 'generic-rtsp'
                                ? 'tcp reachable'
                                : dev.status}
                            </Badge>
                            {dev.status === 'online' && dev.vendor !== 'generic-rtsp' && (
                              <span className="text-[10px] text-amber-400/90">
                                unauthenticated
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">{dev.name}</div>
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            {dev.hasCredentials && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-400/90">
                                <Lock className="h-2.5 w-2.5" />
                                encrypted
                              </span>
                            )}
                            {dev.manualRtspUrl && <span className="font-mono">manual RTSP</span>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant="secondary">{dev.vendor}</Badge>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          <div className="text-foreground">{dev.host}</div>
                          <div className="text-muted-foreground">
                            HTTP:{dev.httpPort} · ONVIF:{dev.onvifPort} · RTSP:{dev.rtspPort}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {dev.groupId ? groupMap.get(dev.groupId) ?? 'Unknown' : '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono">{dev.channels.length}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                          {formatRelativeTime(dev.lastCheckedAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={demoMode || isTesting}
                              onClick={() => void handleTest(dev)}
                              title="Run real connectivity probe"
                            >
                              {isTesting ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <PlugZap className="h-3 w-3" />
                              )}
                              Test
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setDetailDeviceId(dev.id)}
                              title="Inspect device info, capabilities, and channels"
                            >
                              <Settings2 className="h-3 w-3" />
                              Channels
                            </Button>
                            {!demoMode && (
                              <>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => {
                                    setEditingDevice(dev);
                                    setFormOpen(true);
                                  }}
                                  title="Edit device"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="text-rose-400 hover:bg-rose-500/10 hover:text-rose-300"
                                  onClick={() => void handleDelete(dev)}
                                  title="Delete device"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <DeviceFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingDevice={editingDevice}
        vendors={vendors}
        groups={groups}
      />

      <DeviceDetailModal
        device={detailDevice}
        onClose={() => setDetailDeviceId(null)}
        readOnly={demoMode}
      />
    </div>
  );
}
