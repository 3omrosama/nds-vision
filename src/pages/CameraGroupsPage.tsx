import * as React from 'react';
import { FolderTree, MapPin, Plus, Trash2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useVmsStore } from '@/store/useVmsStore';
import { DEMO_DEVICES, DEMO_GROUPS } from '@/lib/demo-data';

export function CameraGroupsPage() {
  const { groups, devices, settings, createGroup, deleteGroup } = useVmsStore();
  const demoMode = Boolean(settings?.demoMode);
  const displayedGroups = demoMode ? DEMO_GROUPS : groups;
  const displayedDevices = demoMode ? DEMO_DEVICES : devices;

  const [name, setName] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await createGroup({ name, location, description });
      setName('');
      setLocation('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Create Group Form */}
      <Card>
        <CardHeader>
          <CardTitle>Create Location / Branch Group</CardTitle>
          <CardDescription>Group DVRs and cameras by building, floor, or branch site</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-3">
            {error && (
              <div className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
                {error}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="grp-name">Group Name *</Label>
              <Input
                id="grp-name"
                required
                disabled={demoMode}
                placeholder="e.g. Branch 02 — Retail Floor"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grp-loc">Location / Address</Label>
              <Input
                id="grp-loc"
                disabled={demoMode}
                placeholder="e.g. North Wing, Level 2"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grp-desc">Description</Label>
              <Input
                id="grp-desc"
                disabled={demoMode}
                placeholder="Optional site notes"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={demoMode || saving} className="w-full">
              <Plus className="h-3.5 w-3.5" />
              Create Group
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Group List */}
      <div className="space-y-3 lg:col-span-2">
        {displayedGroups.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <FolderTree className="h-8 w-8 text-muted-foreground/50" />
              <p className="mt-2 text-xs font-medium text-foreground">No camera groups yet</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Create groups to organize multi-vendor devices by branch or perimeter zone.
              </p>
            </CardContent>
          </Card>
        ) : (
          displayedGroups.map((grp) => {
            const assigned = displayedDevices.filter((d) => d.groupId === grp.id);
            const online = assigned.filter((d) => d.status === 'online').length;
            return (
              <Card key={grp.id}>
                <CardContent className="flex items-start justify-between p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{grp.name}</span>
                      <Badge variant="secondary">
                        {assigned.length} device{assigned.length === 1 ? '' : 's'}
                      </Badge>
                      {assigned.length > 0 && (
                        <Badge variant={online === assigned.length ? 'online' : 'warning'}>
                          {online}/{assigned.length} online
                        </Badge>
                      )}
                    </div>
                    {grp.location && (
                      <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3 w-3" />
                        {grp.location}
                      </div>
                    )}
                    {grp.description && (
                      <p className="text-xs text-muted-foreground">{grp.description}</p>
                    )}
                  </div>
                  {!demoMode && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-rose-400 hover:bg-rose-500/10"
                      onClick={() => void deleteGroup(grp.id)}
                      title="Delete group (devices remain unassigned)"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
