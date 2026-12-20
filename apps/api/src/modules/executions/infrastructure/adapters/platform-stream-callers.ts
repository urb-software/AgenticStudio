import { Injectable } from '@nestjs/common';
import { CallerCheck } from '../../../../platform/auth/caller-check.js';
import type { StreamCallers } from '../../application/ports/stream-callers.js';

@Injectable()
export class PlatformStreamCallers implements StreamCallers {
  constructor(private readonly sessions: CallerCheck) {}

  idOf(request: unknown): string | undefined {
    return this.sessions.idOf(request);
  }

  isActive(sessionId: string): Promise<boolean> {
    return this.sessions.isActive(sessionId);
  }

  apiTokenIdOf(request: unknown): string | undefined {
    return this.sessions.apiTokenIdOf(request);
  }

  isApiTokenActive(request: unknown): Promise<boolean> {
    return this.sessions.isApiTokenActive(request);
  }
}
