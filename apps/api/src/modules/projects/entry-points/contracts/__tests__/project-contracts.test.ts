import { describe, expect, it, vi } from 'vitest';
import type { GetWorkerEnvironmentFileHandler } from '../../../application/features/get-worker-environment-file/handler.js';
import type { GetRunStartPointHandler } from '../../../application/features/get-run-start-point/handler.js';
import { ProjectEnvironmentFiles } from '../environment-files.js';
import { ProjectsRepositories } from '../project-repositories.js';

describe('the contracts adapters of projects', () => {
  it('ProjectsRepositories maps startPointFor to the handler and returns its answer', async () => {
    const answer = { status: 'no_repository' } as const;
    const execute = vi.fn().mockResolvedValue(answer);
    const none = {} as never;
    const adapter = new ProjectsRepositories(
      { execute } as unknown as GetRunStartPointHandler,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
    );

    await expect(adapter.startPointFor('p-1')).resolves.toEqual(answer);
    expect(execute).toHaveBeenCalledWith({ projectId: 'p-1' });
  });

  it('ProjectEnvironmentFiles maps forProject to the handler and returns its answer', async () => {
    const execute = vi.fn().mockResolvedValue({ path: '.env', content: 'A=1' });
    const adapter = new ProjectEnvironmentFiles({
      execute,
    } as unknown as GetWorkerEnvironmentFileHandler);

    await expect(adapter.forProject('p-1')).resolves.toEqual({ path: '.env', content: 'A=1' });
    expect(execute).toHaveBeenCalledWith({ projectId: 'p-1' });
  });
});
