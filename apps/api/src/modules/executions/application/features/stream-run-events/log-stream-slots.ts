import { Inject, Injectable } from '@nestjs/common';
import { RUN_LOG_SETTINGS, type RunLogSettings } from '../../ports/run-log-settings.js';

/** In process, as the streams are: one API instance. */
@Injectable()
export class LogStreamSlots {
  private readonly perCaller = new Map<string, number>();
  private total = 0;

  constructor(@Inject(RUN_LOG_SETTINGS) private readonly settings: RunLogSettings) {}

  /**
   * Takes a slot for `caller` (a session or an API token) when it holds fewer than `limit`;
   * returns its release (call it once), or `null` when full. Every holder counts toward the total.
   */
  acquire(caller: string, limit: number = this.settings.streamsPerSession): (() => void) | null {
    const held = this.perCaller.get(caller) ?? 0;
    if (held >= limit || this.total >= this.settings.streamsTotal) {
      return null;
    }
    this.perCaller.set(caller, held + 1);
    this.total += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.total -= 1;
      const left = (this.perCaller.get(caller) ?? 1) - 1;
      if (left > 0) this.perCaller.set(caller, left);
      else this.perCaller.delete(caller);
    };
  }
}
