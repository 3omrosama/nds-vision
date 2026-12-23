import {
  Activity,
  Bell,
  Camera,
  Film,
  FolderTree,
  HardDrive,
  LayoutDashboard,
  MonitorPlay,
  Settings,
  Shield,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NavSection } from '@/types/vms';

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  unacknowledgedEvents: number;
  deviceCount: number;
  onlineCount: number;
  demoMode: boolean;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'live-view', label: 'Live View', icon: MonitorPlay },
  { id: 'devices', label: 'Devices', icon: HardDrive },
  { id: 'camera-groups', label: 'Camera Groups', icon: FolderTree },
  { id: 'playback', label: 'Playback', icon: Film },
  { id: 'events', label: 'Events', icon: Bell },
  { id: 'recordings', label: 'Recordings', icon: Camera },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  active,
  onSelect,
  unacknowledgedEvents,
  deviceCount,
  onlineCount,
  demoMode,
}: SidebarProps) {
  return (
    <aside className="flex h-full w-56 shrink-0 flex-col border-r border-border bg-[#0b1019]">
      {/* Brand header */}
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/15 border border-primary/30 text-primary">
          <Shield className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold tracking-tight text-foreground">NDS Vision</span>
          </div>
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Multi-Vendor VMS
          </p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors',
                isActive
                  ? 'bg-primary/15 text-primary border border-primary/25'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground border border-transparent'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {item.id === 'events' && unacknowledgedEvents > 0 && (
                <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                  {unacknowledgedEvents > 99 ? '99+' : unacknowledgedEvents}
                </span>
              )}
              {item.id === 'devices' && deviceCount > 0 && (
                <span className="font-mono text-[10px] text-muted-foreground">
                  {onlineCount}/{deviceCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Telemetry Footer */}
      <div className="border-t border-border p-3 text-[11px] text-muted-foreground space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            <span>Core Engine</span>
          </span>
          <span className="font-mono text-[10px] text-emerald-400">READY</span>
        </div>
        <div className="flex items-center justify-between text-[10px]">
          <span>Build Phase</span>
          <span className="font-mono text-foreground/80">Phase 1 · v0.1.0</span>
        </div>
        {demoMode && (
          <div className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-center text-[10px] font-semibold text-amber-300">
            DEMO MODE ACTIVE
          </div>
        )}
      </div>
    </aside>
  );
}
