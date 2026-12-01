import { ZodValidationPipe } from 'nestjs-zod';
import { describe, expect, it, vi } from 'vitest';
import type { ReportRunStepHandler } from '../../../../../application/features/report-run-step/handler.js';
import { ReportRunStepEndpoint } from '../endpoint.js';
import { ReportRunStepRequestDto } from '../schema.js';

const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const WORKING_COPY = { runBranch: 'agent/x', commits: [], hasUncommittedChanges: false };
const USAGE = {
  model: 'claude-sonnet-5-5',
  inputTokens: 1,
  outputTokens: 2,
  cacheReadTokens: 3,
  cacheWriteTokens: 4,
};
const body = (usage: unknown) => ({
  workerId: WORKER,
  index: 1,
  kind: 'start',
  result: { outcome: 'done', summary: 'x', usage },
  workingCopy: WORKING_COPY,
});

/** What the framework does with a request body before the endpoint runs. */
const validate = (value: unknown) =>
  new ZodValidationPipe().transform(value, { type: 'body', metatype: ReportRunStepRequestDto });

describe('the report of a Run step with Token usage', () => {
  it('reaches the handler with its usage when every figure is valid', async () => {
    const execute = vi.fn(() => Promise.resolve({ index: 1 }));
    const endpoint = new ReportRunStepEndpoint({ execute } as unknown as ReportRunStepHandler);

    await endpoint.report('run-1', validate(body(USAGE)) as ReportRunStepRequestDto);

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ result: expect.objectContaining({ usage: USAGE }) }),
    );
  });

  it.each([
    ['a negative count', { ...USAGE, inputTokens: -1 }],
    ['a fractional count', { ...USAGE, outputTokens: 1.5 }],
    ['a count that is not a number', { ...USAGE, cacheReadTokens: '3' }],
    ['an oversized count', { ...USAGE, cacheWriteTokens: 1_000_000_001 }],
    ['an oversized cost', { ...USAGE, reportedCostUsd: 10_001 }],
    ['a negative cost', { ...USAGE, reportedCostUsd: -1 }],
    ['a model that is too long', { ...USAGE, model: 'm'.repeat(129) }],
    ['a model with a line break', { ...USAGE, model: 'a\nb' }],
  ])('is refused as malformed for %s, so the handler stores nothing', (_name, usage) => {
    expect(() => validate(body(usage))).toThrow();
  });
});
