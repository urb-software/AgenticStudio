import { Injectable } from '@nestjs/common';
import { CallerCheck } from '../../../../platform/auth/caller-check.js';
import type { StreamCallers } from '../../application/ports/stream-callers.js';

@Injectable()
export class PlatformStreamCallers implements StreamCallers {
  constructor(private readonly callers: CallerCheck) {}

  idOf(request: unknown): string | undefined {
    return this.callers.idOf(request);
  }

  isActive(sessionId: string): Promise<boolean> {
    return this.callers.isActive(sessionId);
  }

  apiTokenIdOf(request: unknown): string | undefined {
    return this.callers.apiTokenIdOf(request);
  }

  isApiTokenActive(request: unknown): Promise<boolean> {
    return this.callers.isApiTokenActive(request);
  }
}
