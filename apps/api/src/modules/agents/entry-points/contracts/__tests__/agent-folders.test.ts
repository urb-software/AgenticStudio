import { describe, expect, it, vi } from 'vitest';
import type { ReadAgentFolderHandler } from '../../../application/features/read-agent-folder/handler.js';
import { ReadAgentFolderAgentFolders } from '../agent-folders.js';

function adapter(answer: unknown) {
  const execute = vi.fn().mockResolvedValue(answer);
  return {
    folders: new ReadAgentFolderAgentFolders({ execute } as unknown as ReadAgentFolderHandler),
    execute,
  };
}

describe('the agent folders adapter', () => {
  it('maps the call and the files of a found folder', async () => {
    const content = new Uint8Array([1]);
    const { folders, execute } = adapter({
      status: 'found',
      files: [{ path: 'run.sh', executable: true, content }],
    });

    await expect(folders.folderAt('a', 'c1')).resolves.toEqual({
      status: 'found',
      files: [{ path: 'run.sh', executable: true, content }],
    });
    expect(execute).toHaveBeenCalledWith({ name: 'a', commit: 'c1' });
  });

  it('maps an invalid folder with its problems', async () => {
    const problems = [{ code: 'x', path: 'AGENT.md' }];
    const { folders } = adapter({ status: 'invalid', problems });

    await expect(folders.folderAt('a', 'c1')).resolves.toEqual({ status: 'invalid', problems });
  });

  it('maps an unavailable folder', async () => {
    const { folders } = adapter({ status: 'unavailable' });

    await expect(folders.folderAt('a', 'c1')).resolves.toEqual({ status: 'unavailable' });
  });

  it.each(['read_failed', 'tree_cut'])('maps an unreadable folder (%s)', async (reason) => {
    const { folders } = adapter({ status: 'unreadable', reason });

    await expect(folders.folderAt('a', 'c1')).resolves.toEqual({ status: 'unreadable', reason });
  });
});
