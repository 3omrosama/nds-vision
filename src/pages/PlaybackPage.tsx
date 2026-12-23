import { Film, ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function PlaybackPage() {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Film className="h-4 w-4 text-primary" />
              Device Recording Playback
            </CardTitle>
            <CardDescription>
              ONVIF Profile G & vendor-specific recording search, timeline scrubbing, and export
            </CardDescription>
          </div>
          <Badge variant="warning">Scheduled for Phase 5</Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-start gap-3 rounded-md border border-border bg-background/50 p-4 text-xs text-muted-foreground">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">No Simulated Playback</p>
            <p>
              Per NDS Vision engineering standards, playback is never mocked with fake timelines.
              Real DVR/NVR recording search, timeline navigation, speed controls, and recording
              export will connect via ONVIF Profile G and Hikvision ISAPI in Phase 5 after ONVIF
              discovery (Phase 2), FFmpeg streaming (Phase 3), and vendor adapters (Phase 4).
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
