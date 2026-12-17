import { Injectable } from '@nestjs/common';
import type {
  DefinitionsPublish,
  DefinitionsPublishInput,
  DefinitionsPublishResult,
} from '../../contracts/index.js';
import { PublishDefinitionsHandler } from '../../application/features/publish-definitions/handler.js';

/**
 * The driving adapter of {@link DefinitionsPublish}: it maps the call to the handler and holds no
 * rule.
 */
@Injectable()
export class ProjectDefinitionsPublish implements DefinitionsPublish {
  constructor(private readonly handler: PublishDefinitionsHandler) {}

  async publish(input: DefinitionsPublishInput): Promise<DefinitionsPublishResult> {
    const result = await this.handler.execute({
      baseCommit: input.baseCommit,
      changes: input.changes.map(({ path, content, executable }) => ({
        path,
        content,
        executable,
      })),
      message: input.message,
      identity: { name: input.identity.name, email: input.identity.email },
    });
    if (result.status === 'published') return { status: 'published', commit: result.commit };
    return { status: result.status };
  }
}
