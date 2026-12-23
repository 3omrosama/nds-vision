import { Camera } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useVmsStore } from '@/store/useVmsStore';

export function RecordingsPage() {
  const { recordings } = useVmsStore();

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Camera className="h-4 w-4 text-primary" />
              Local Recordings & Export Archive
            </CardTitle>
            <CardDescription>
              SQLite metadata index of locally recorded streams and exported clips
            </CardDescription>
          </div>
          <Badge variant="secondary">{recordings.length} indexed</Badge>
        </div>
      </CardHeader>
      <CardContent>
        {recordings.length === 0 ? (
          <div className="rounded-md border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
            No local recordings indexed yet. Local FFmpeg recording and snapshot capture will
            populate this library in Phases 3 & 5.
          </div>
        ) : (
          <div className="divide-y divide-border/70">
            {recordings.map((rec) => (
              <div key={rec.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <div className="font-mono text-foreground">{rec.filePath || rec.id}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {rec.startTime} · {rec.codec || 'unknown codec'}
                  </div>
                </div>
                <Badge variant="secondary">{rec.source}</Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
