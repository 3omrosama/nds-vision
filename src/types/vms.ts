import type { NdsVisionApi } from '@shared/contracts';

declare global {
  interface Window {
    ndsVision?: NdsVisionApi;
  }
}

export type NavSection =
  | 'dashboard'
  | 'live-view'
  | 'devices'
  | 'camera-groups'
  | 'playback'
  | 'events'
  | 'recordings'
  | 'settings';
