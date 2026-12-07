import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { redactSecrets } from '../../../../platform/http/redact.js';
import { SweepOrphanedServerTokensHandler } from '../../application/features/sweep-orphaned-server-tokens/handler.js';

export const SERVER_TOKEN_SWEEP_SETTINGS = Symbol('SERVER_TOKEN_SWEEP_SETTINGS');

export interface ServerTokenSweepSettings {
  intervalMs: number;
}

/** Runs the leftover-token sweep at the interval of its settings, one pass at a time. */
@Injectable()
export class ServerTokenSweepScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('ServerTokenSweep');
  private timer: NodeJS.Timeout | undefined;
  private sweeping = false;

  constructor(
    private readonly sweep: SweepOrphanedServerTokensHandler,
    @Inject(SERVER_TOKEN_SWEEP_SETTINGS) private readonly settings: ServerTokenSweepSettings,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), this.settings.intervalMs);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async tick(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.sweep.execute();
    } catch (error) {
      this.logger.error(
        'The server token sweep failed; it runs again at the next interval.',
        redactSecrets(error instanceof Error ? error.message : String(error)),
      );
    } finally {
      this.sweeping = false;
    }
  }
}
