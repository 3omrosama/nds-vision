import * as React from 'react';
import { CheckCircle2, Loader2, Lock, PlugZap, XCircle } from 'lucide-react';
import type {
  CameraGroup,
  ConnectivityTestResult,
  CreateDeviceInput,
  DeviceRecord,
  VendorId,
  VendorMetadata,
} from '@shared/contracts';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { useVmsStore } from '@/store/useVmsStore';

interface DeviceFormDialogProps {
  open: boolean;
  onClose: () => void;
  editingDevice: DeviceRecord | null;
  vendors: VendorMetadata[];
  groups: CameraGroup[];
}

export function DeviceFormDialog({
  open,
  onClose,
  editingDevice,
  vendors,
  groups,
}: DeviceFormDialogProps) {
  const { createDevice, updateDevice, testDraftConnection } = useVmsStore();

  const [name, setName] = React.useState('');
  const [vendor, setVendor] = React.useState<VendorId>('onvif');
  const [host, setHost] = React.useState('');
  const [httpPort, setHttpPort] = React.useState(80);
  const [httpsPort, setHttpsPort] = React.useState(443);
  const [onvifPort, setOnvifPort] = React.useState(80);
  const [rtspPort, setRtspPort] = React.useState(554);
  const [useHttps, setUseHttps] = React.useState(false);
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [manualRtspUrl, setManualRtspUrl] = React.useState('');
  const [groupId, setGroupId] = React.useState<string>('');

  const [submitting, setSubmitting] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [testResult, setTestResult] = React.useState<ConnectivityTestResult | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setFormError(null);
    setTestResult(null);

    if (editingDevice) {
      setName(editingDevice.name);
      setVendor(editingDevice.vendor);
      setHost(editingDevice.host);
      setHttpPort(editingDevice.httpPort);
      setHttpsPort(editingDevice.httpsPort);
      setOnvifPort(editingDevice.onvifPort);
      setRtspPort(editingDevice.rtspPort);
      setUseHttps(editingDevice.useHttps);
      setUsername(editingDevice.username);
      setPassword('');
      setManualRtspUrl(editingDevice.manualRtspUrl ?? '');
      setGroupId(editingDevice.groupId ?? '');
    } else {
      setName('');
      setVendor('onvif');
      setHost('');
      setHttpPort(80);
      setHttpsPort(443);
      setOnvifPort(80);
      setRtspPort(554);
      setUseHttps(false);
      setUsername('admin');
      setPassword('');
      setManualRtspUrl('');
      setGroupId('');
    }
  }, [open, editingDevice]);

  const handleVendorChange = (nextVendor: VendorId) => {
    setVendor(nextVendor);
    if (!editingDevice) {
      const meta = vendors.find((v) => v.id === nextVendor);
      if (meta) {
        setHttpPort(meta.defaultHttpPort);
        setHttpsPort(meta.defaultHttpsPort);
        setOnvifPort(meta.defaultOnvifPort);
        setRtspPort(meta.defaultRtspPort);
      }
    }
  };

  const buildPayload = (): CreateDeviceInput => ({
    name: name.trim(),
    vendor,
    host: host.trim(),
    httpPort: Number(httpPort),
    httpsPort: Number(httpsPort),
    onvifPort: Number(onvifPort),
    rtspPort: Number(rtspPort),
    useHttps,
    username: username.trim(),
    password: password.length > 0 ? password : undefined,
    manualRtspUrl: manualRtspUrl.trim() || null,
    groupId: groupId || null,
  });

  const handleTest = async () => {
    setFormError(null);
    setTestResult(null);
    setTesting(true);
    try {
      const payload = buildPayload();
      const result = await testDraftConnection(payload);
      setTestResult(result);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (editingDevice) {
        await updateDevice({
          id: editingDevice.id,
          name: name.trim(),
          vendor,
          host: host.trim(),
          httpPort: Number(httpPort),
          httpsPort: Number(httpsPort),
          onvifPort: Number(onvifPort),
          rtspPort: Number(rtspPort),
          useHttps,
          username: username.trim(),
          ...(password.length > 0 ? { password } : {}),
          manualRtspUrl: manualRtspUrl.trim() || null,
          groupId: groupId || null,
        });
      } else {
        await createDevice(buildPayload());
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const selectedVendorMeta = vendors.find((v) => v.id === vendor);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingDevice ? `Edit Device — ${editingDevice.name}` : 'Add DVR / NVR / IP Camera'}
      description="Configure device address, protocol ports, credentials, or direct RTSP URL. Passwords are encrypted at rest."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="dev-name">Device Name *</Label>
            <Input
              id="dev-name"
              required
              placeholder="e.g. Main Building NVR-01"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dev-vendor">Vendor Adapter *</Label>
            <Select
              id="dev-vendor"
              value={vendor}
              onChange={(e) => handleVendorChange(e.target.value as VendorId)}
            >
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.displayName}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {selectedVendorMeta && (
          <div className="rounded-md border border-border/80 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground">{selectedVendorMeta.displayName}:</span>{' '}
            {selectedVendorMeta.description}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="dev-host">IP Address or Hostname *</Label>
            <Input
              id="dev-host"
              required
              className="font-mono"
              placeholder="192.168.1.100 or nvr.local"
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="dev-group">Location / Branch Group</Label>
            <Select
              id="dev-group"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {g.location ? ` (${g.location})` : ''}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="dev-http">HTTP Port</Label>
            <Input
              id="dev-http"
              type="number"
              min={1}
              max={65535}
              className="font-mono"
              value={httpPort}
              onChange={(e) => setHttpPort(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-https">HTTPS Port</Label>
            <Input
              id="dev-https"
              type="number"
              min={1}
              max={65535}
              className="font-mono"
              value={httpsPort}
              onChange={(e) => setHttpsPort(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-onvif">ONVIF Port</Label>
            <Input
              id="dev-onvif"
              type="number"
              min={1}
              max={65535}
              className="font-mono"
              value={onvifPort}
              onChange={(e) => setOnvifPort(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-rtsp">RTSP Port</Label>
            <Input
              id="dev-rtsp"
              type="number"
              min={1}
              max={65535}
              className="font-mono"
              value={rtspPort}
              onChange={(e) => setRtspPort(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            id="dev-use-https"
            type="checkbox"
            checked={useHttps}
            onChange={(e) => setUseHttps(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-border bg-background accent-primary"
          />
          <Label htmlFor="dev-use-https" className="cursor-pointer text-foreground/90">
            Prefer HTTPS for management API requests
          </Label>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-md border border-border/70 bg-background/40 p-3">
          <div className="space-y-1.5">
            <Label htmlFor="dev-user">Username</Label>
            <Input
              id="dev-user"
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dev-pass" className="flex items-center gap-1">
              <Lock className="h-3 w-3 text-emerald-400" />
              Password {editingDevice?.hasCredentials ? '(leave blank to keep)' : ''}
            </Label>
            <Input
              id="dev-pass"
              type="password"
              autoComplete="new-password"
              placeholder={
                editingDevice?.hasCredentials ? '•••••••• (stored encrypted)' : 'Device password'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dev-rtsp-url">
            Manual RTSP Stream URL (for non-ONVIF devices or custom paths)
          </Label>
          <Input
            id="dev-rtsp-url"
            className="font-mono"
            placeholder="rtsp://192.168.1.100:554/stream1"
            value={manualRtspUrl}
            onChange={(e) => setManualRtspUrl(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Do not embed passwords in the URL; NDS Vision injects encrypted credentials securely at
            connection time.
          </p>
        </div>

        {testResult && (
          <div
            className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
              testResult.reachable
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
            }`}
          >
            {testResult.reachable ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">
                {testResult.reachable
                  ? testResult.probeType === 'tcp_only'
                    ? 'TCP Port Reachable (Unauthenticated — Vendor Auth Not Verified)'
                    : testResult.authenticated
                      ? 'RTSP Authenticated Successfully'
                      : 'RTSP Endpoint Reachable (No Auth Required)'
                  : 'Connection Failed'}{' '}
                · {testResult.protocol}
                {testResult.latencyMs !== null ? ` (${testResult.latencyMs}ms)` : ''}
              </div>
              <div className="text-[11px] opacity-90">{testResult.message}</div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={testing || !host.trim()}
            onClick={() => void handleTest()}
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <PlugZap className="h-3.5 w-3.5" />
            )}
            Test Connectivity
          </Button>

          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingDevice ? 'Save Changes' : 'Add Device'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
