import * as React from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { DashboardPage } from '@/pages/DashboardPage';
import { LiveViewPage } from '@/pages/LiveViewPage';
import { DevicesPage } from '@/pages/DevicesPage';
import { CameraGroupsPage } from '@/pages/CameraGroupsPage';
import { PlaybackPage } from '@/pages/PlaybackPage';
import { EventsPage } from '@/pages/EventsPage';
import { RecordingsPage } from '@/pages/RecordingsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { useVmsStore } from '@/store/useVmsStore';

export function App() {
  const { activeSection, bootstrap } = useVmsStore();

  React.useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardPage />;
      case 'live-view':
        return <LiveViewPage />;
      case 'devices':
        return <DevicesPage />;
      case 'camera-groups':
        return <CameraGroupsPage />;
      case 'playback':
        return <PlaybackPage />;
      case 'events':
        return <EventsPage />;
      case 'recordings':
        return <RecordingsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage />;
    }
  };

  return <AppShell>{renderSection()}</AppShell>;
}

export default App;
