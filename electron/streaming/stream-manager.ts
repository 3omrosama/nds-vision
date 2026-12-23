import type { Logger } from '../core/logger';

export interface ActiveStreamHandle {
  streamId: string;
  deviceId: string;
  channelId: string;
  startedAt: string;
  stop: () => Promise<void>;
}

/**
 * Layer F: Video Streaming Engine coordinator.
 * Phase 1 establishes concurrency enforcement, active session tracking, and guaranteed
 * graceful process teardown on shutdown. Phase 3 integrates the FFmpeg remux pipeline.
 */
export class StreamManager {
  private readonly sessions = new Map<string, ActiveStreamHandle>();
  private readonly logger: Logger;
  private maxConcurrentStreams: number;

  constructor(logger: Logger, maxConcurrentStreams = 16) {
    this.logger = logger.child('StreamManager');
    this.maxConcurrentStreams = maxConcurrentStreams;
  }

  setMaxConcurrentStreams(limit: number): void {
    this.maxConcurrentStreams = Math.max(1, Math.min(limit, 64));
  }

  getMaxConcurrentStreams(): number {
    return this.maxConcurrentStreams;
  }

  getActiveCount(): number {
    return this.sessions.size;
  }

  registerSession(handle: ActiveStreamHandle): void {
    if (this.sessions.size >= this.maxConcurrentStreams && !this.sessions.has(handle.streamId)) {
      throw new Error(
        `Stream concurrency limit (${this.maxConcurrentStreams}) reached. Stop an active stream or adjust settings.`
      );
    }
    this.sessions.set(handle.streamId, handle);
    this.logger.info('Stream session registered', {
      streamId: handle.streamId,
      activeCount: this.sessions.size,
    });
  }

  async stopSession(streamId: string): Promise<void> {
    const session = this.sessions.get(streamId);
    if (!session) return;
    this.sessions.delete(streamId);
    try {
      await session.stop();
    } catch (err) {
      this.logger.warn('Error stopping stream session', {
        streamId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    this.logger.info(`Stopping ${ids.length} active stream session(s)`);
    await Promise.allSettled(ids.map((id) => this.stopSession(id)));
  }
}
