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
 * Phase 1 establishes concurrency enforcement, duplicate-handle protection,
 * idempotent concurrent session teardown, and guaranteed graceful shutdown.
 * Phase 3 integrates the FFmpeg remux pipeline.
 */
export class StreamManager {
  private readonly sessions = new Map<string, ActiveStreamHandle>();
  private readonly stoppingPromises = new Map<string, Promise<void>>();
  private readonly logger: Logger;
  private maxConcurrentStreams: number;
  private isDisposed = false;

  constructor(logger: Logger, maxConcurrentStreams = 16) {
    this.logger = logger.child('StreamManager');
    this.maxConcurrentStreams = this.validateLimit(maxConcurrentStreams);
  }

  private validateLimit(limit: number): number {
    if (!Number.isInteger(limit) || limit < 1 || limit > 64) {
      throw new Error(`Invalid stream concurrency limit "${limit}". Expected an integer between 1 and 64.`);
    }
    return limit;
  }

  setMaxConcurrentStreams(limit: number): void {
    const validated = this.validateLimit(limit);
    if (validated < this.sessions.size) {
      throw new Error(
        `Cannot lower stream concurrency limit to ${validated} while ${this.sessions.size} stream(s) are active. Stop excess streams first.`
      );
    }
    this.maxConcurrentStreams = validated;
  }

  getMaxConcurrentStreams(): number {
    return this.maxConcurrentStreams;
  }

  getActiveCount(): number {
    return this.sessions.size;
  }

  hasSession(streamId: string): boolean {
    return this.sessions.has(streamId);
  }

  listSessionIds(): string[] {
    return Array.from(this.sessions.keys());
  }

  registerSession(handle: ActiveStreamHandle): void {
    if (this.isDisposed) {
      throw new Error('Cannot register stream session: StreamManager is shutting down.');
    }
    if (!handle.streamId || !handle.streamId.trim()) {
      throw new Error('Stream session requires a non-empty streamId.');
    }
    if (this.sessions.has(handle.streamId)) {
      throw new Error(
        `Stream session "${handle.streamId}" is already active. Stop the existing session before registering a replacement.`
      );
    }
    if (this.stoppingPromises.has(handle.streamId)) {
      throw new Error(
        `Stream session "${handle.streamId}" is currently stopping. Wait for teardown to finish before re-registering.`
      );
    }
    if (this.sessions.size >= this.maxConcurrentStreams) {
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

  /**
   * Idempotent and concurrency-safe stop for a single stream session.
   * Repeated or simultaneous calls for the same streamId share one in-flight stop promise,
   * guaranteeing handle.stop() is invoked at most once and failed callbacks never leak handles.
   */
  async stopSession(streamId: string): Promise<void> {
    const existingStop = this.stoppingPromises.get(streamId);
    if (existingStop) {
      return existingStop;
    }

    const session = this.sessions.get(streamId);
    if (!session) {
      return;
    }

    // Remove from active map immediately so no second caller starts a parallel stop
    this.sessions.delete(streamId);

    const stopPromise = (async () => {
      try {
        await session.stop();
      } catch (err) {
        this.logger.warn('Error stopping stream session', {
          streamId,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        this.stoppingPromises.delete(streamId);
      }
    })();

    this.stoppingPromises.set(streamId, stopPromise);
    return stopPromise;
  }

  /**
   * Concurrency-safe teardown of all active and in-flight stopping sessions.
   */
  async stopAll(options?: { markDisposed?: boolean }): Promise<void> {
    if (options?.markDisposed) {
      this.isDisposed = true;
    }

    const activeIds = Array.from(this.sessions.keys());
    const inFlight = Array.from(this.stoppingPromises.values());
    this.logger.info(
      `Stopping ${activeIds.length} active stream session(s) and awaiting ${inFlight.length} in-flight teardown(s)`
    );

    await Promise.allSettled([
      ...activeIds.map((id) => this.stopSession(id)),
      ...inFlight,
    ]);
  }
}
