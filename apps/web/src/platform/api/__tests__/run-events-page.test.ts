import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUN_EVENTS_PAGE_MAX } from '..';

// The page size the client asks for is the API's largest, which the OpenAPI contract states.
describe('the events page size', () => {
  it('is the maximum the OpenAPI contract allows for `limit`', () => {
    const contract = JSON.parse(
      readFileSync(join(__dirname, '../../../../../api/openapi.json'), 'utf8'),
    ) as {
      paths: Record<
        string,
        { get: { parameters: { name: string; schema: { maximum?: number } }[] } }
      >;
    };
    const limit = contract.paths['/api/runs/{runId}/events']!.get.parameters.find(
      (parameter) => parameter.name === 'limit',
    );

    expect(RUN_EVENTS_PAGE_MAX).toBe(limit!.schema.maximum);
  });
});
