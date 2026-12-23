import * as React from 'react';
import { Grid2x2, Grid3x3, Maximize2, MonitorPlay, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useVmsStore } from '@/store/useVmsStore';
import { DEMO_DEVICES } from '@/lib/demo-data';

type LayoutId = '1x1' | '2x2' | '3x3' | '4x4' | '5x5' | '6x6';

const LAYOUT_GRIDS: Record<LayoutId, { cols: number; cells: number; label: string }> = {
  '1x1': { cols: 1, cells: 1, label: '1×1' },
  '2x2': { cols: 2, cells: 4, label: '2×2' },
  '3x3': { cols: 3, cells: 9, label: '3×3' },
  '4x4': { cols: 4, cells: 16, label: '4×4' },
  '5x5': { cols: 5, cells: 25, label: '5×5' },
  '6x6': { cols: 6, cells: 36, label: '6×6' },
};

export function LiveViewPage() {
  const { devices, settings } = useVmsStore();
  const demoMode = Boolean(settings?.demoMode);
  const displayedDevices = demoMode ? DEMO_DEVICES : devices;

  const [layout, setLayout] = React.useState<LayoutId>('2x2');
  const grid = LAYOUT_GRIDS[layout];

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Matrix Layout
          </span>
          {(Object.keys(LAYOUT_GRIDS) as LayoutId[]).map((id) => (
            <Button
              key={id}
              size="sm"
              variant={layout === id ? 'default' : 'outline'}
              onClick={() => setLayout(id)}
              className="font-mono"
            >
              {id === '1x1' ? (
                <Square className="h-3 w-3" />
              ) : id === '2x2' ? (
                <Grid2x2 className="h-3 w-3" />
              ) : (
                <Grid3x3 className="h-3 w-3" />
              )}
              {LAYOUT_GRIDS[id].label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="warning">Phase 3: FFmpeg Remux Pipeline Pending</Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (!document.fullscreenElement) {
                void document.documentElement.requestFullscreen();
              } else {
                void document.exitFullscreen();
              }
            }}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fullscreen
          </Button>
        </div>
      </div>

      {/* Camera Matrix & Channel Sidebar */}
      <div className="flex min-h-0 flex-1 gap-3">
        <Card className="flex w-60 shrink-0 flex-col overflow-hidden">
          <div className="border-b border-border px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Available Channels
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {displayedDevices.length === 0 ? (
              <p className="p-2 text-xs text-muted-foreground">
                No devices configured. Add devices in the Devices tab first.
              </p>
            ) : (
              displayedDevices.map((dev) => (
                <div key={dev.id} className="space-y-1">
                  <div className="flex items-center justify-between px-1.5 text-[11px] font-semibold text-foreground/90">
                    <span className="truncate">{dev.name}</span>
                    <span
                      className={`h-2 w-2 rounded-full ${
                        dev.status === 'online' ? 'bg-emerald-400' : 'bg-rose-500'
                      }`}
                    />
                  </div>
                  {dev.channels.length === 0 ? (
                    <div className="px-2 text-[10px] text-muted-foreground">
                      No channels configured
                    </div>
                  ) : (
                    dev.channels.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between rounded border border-border/60 bg-background/50 px-2 py-1.5 text-[11px]"
                      >
                        <span className="truncate">{ch.name}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          CH{ch.channelNumber}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Grid Viewport */}
        <div
          className="grid min-h-0 flex-1 gap-1.5 rounded-lg border border-border bg-[#06090f] p-1.5"
          style={{
            gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${grid.cols}, minmax(0, 1fr))`,
          }}
        >
          {Array.from({ length: grid.cells }).map((_, idx) => (
            <div
              key={idx}
              className="flex flex-col items-center justify-center rounded border border-border/50 bg-[#0b1019]/80 p-2 text-center"
            >
              <MonitorPlay className="h-5 w-5 text-muted-foreground/40" />
              <span className="mt-1 font-mono text-[10px] text-muted-foreground">
                CELL {String(idx + 1).padStart(2, '0')}
              </span>
              {idx === 0 && (
                <span className="mt-1 max-w-[200px] text-[10px] text-muted-foreground/70">
                  Real RTSP → FFmpeg remux playback activates in Phase 3 (no placeholder streams)
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
