import { type LookupResultRequest, lookupResultRequestSchema } from '@agentic-studio/contracts';
import { Body, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { WorkerController } from '../../../../../../platform/auth/worker-route.js';
import {
  FieldProblemException,
  zodFieldErrors,
} from '../../../../../../platform/http/problem-details.js';
import { lookupKindMismatch, lookupNotFound, lookupNotHeld } from '../../shared/problems.js';
import {
  LookupKindMismatchError,
  LookupNotFoundError,
  LookupNotHeldError,
} from '../../../../domain/errors/lookup-errors.js';
import { ReportLookupResultHandler } from '../../../../application/features/report-lookup-result/handler.js';
import { ReportProjectLookupResultHandler } from '../../../../application/features/report-project-lookup-result/handler.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@WorkerController('lookups')
export class ReportLookupResultEndpoint {
  constructor(
    private readonly handler: ReportLookupResultHandler,
    private readonly projectHandler: ReportProjectLookupResultHandler,
  ) {}

  @Post(':lookupId/result')
  @HttpCode(HttpStatus.NO_CONTENT)
  async report(@Param('lookupId') lookupId: string, @Body() body: unknown) {
    const parsed = lookupResultRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new FieldProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The request is invalid.',
        zodFieldErrors(parsed.error),
      );
    }
    if (!UUID.test(lookupId)) throw lookupNotFound();
    try {
      await this.execute(lookupId, parsed.data);
    } catch (error) {
      if (error instanceof LookupNotFoundError) throw lookupNotFound();
      if (error instanceof LookupNotHeldError) throw lookupNotHeld();
      if (error instanceof LookupKindMismatchError) throw lookupKindMismatch();
      throw error;
    }
  }

  /** A lookup is of a Run or of a Project; a failure carries no kind, so the lookup says which. */
  private async execute(lookupId: string, answer: LookupResultRequest): Promise<void> {
    if (answer.ok && (answer.kind === 'issue_list' || answer.kind === 'issue')) {
      return this.projectHandler.execute({ lookupId, answer });
    }
    try {
      await this.handler.execute({
        lookupId,
        answer: answer as Parameters<ReportLookupResultHandler['execute']>[0]['answer'],
      });
    } catch (error) {
      if (error instanceof LookupNotFoundError && !answer.ok) {
        return this.projectHandler.execute({ lookupId, answer });
      }
      throw error;
    }
  }
}
