import { Activity, AlertTriangle, Check, Info } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useVmsStore } from '@/store/useVmsStore';
import { DEMO_EVENTS } from '@/lib/demo-data';

export function EventsPage() {
  const { events, settings, acknowledgeEvent } = useVmsStore();
  const demoMode = Boolean(settings?.demoMode);
  const displayedEvents = demoMode ? DEMO_EVENTS : events;

  return (
    <Card>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5">Severity</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Event</th>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5 text-right">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {displayedEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                    No events recorded yet. Adding devices or running connectivity probes will log
                    real events here.
                  </td>
                </tr>
              ) : (
                displayedEvents.map((evt) => (
                  <tr key={evt.id} className="hover:bg-accent/20">
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          evt.severity === 'error' || evt.severity === 'critical'
                            ? 'offline'
                            : evt.severity === 'warning'
                              ? 'warning'
                              : 'default'
                        }
                      >
                        {evt.severity === 'warning' || evt.severity === 'error' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : evt.severity === 'info' ? (
                          <Info className="h-3 w-3" />
                        ) : (
                          <Activity className="h-3 w-3" />
                        )}
                        {evt.severity}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                      {evt.category}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-foreground">{evt.title}</div>
                      <div className="text-[11px] text-muted-foreground">{evt.message}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                      {new Date(evt.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {evt.acknowledged ? (
                        <Badge variant="muted">Acknowledged</Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={demoMode}
                          onClick={() => void acknowledgeEvent(evt.id)}
                        >
                          <Check className="h-3 w-3" />
                          Acknowledge
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
