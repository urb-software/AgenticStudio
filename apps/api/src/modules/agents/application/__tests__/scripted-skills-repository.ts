import { vi } from 'vitest';
import type {
  DefinitionsBlobsResult,
  DefinitionsRepositoryReads,
  DefinitionsFilesResult,
  DefinitionsTreeEntry,
  DefinitionsTreeResult,
} from '../../../projects/contracts/index.js';
import { currentOf } from './fake-definitions-repository.js';

export const COMMIT = 'a'.repeat(40);

/** A scripted definitions Repository for the Run skills handlers; a read the script lacks is missing. */
export const SKILL = (name: string, extra = '') =>
  `---\nname: ${name}\ndescription: Does ${name}\n${extra}---\nHow to ${name}.\n`;

export const file = (path: string, size = 10, executable = false): DefinitionsTreeEntry => ({
  path,
  kind: 'file',
  size,
  executable,
});

export interface Script {
  entries?: DefinitionsTreeEntry[];
  truncated?: boolean;
  tree?: DefinitionsTreeResult;
  texts?: Record<string, string>;
  bytes?: Record<string, Uint8Array>;
  readFiles?: DefinitionsFilesResult;
  readBlobs?: DefinitionsBlobsResult;
}

export function scriptedRepository(script: Script) {
  const texts = script.texts ?? {};
  const bytes = script.bytes ?? {};
  const fake = {
    current: vi.fn(() => Promise.resolve(currentOf({ state: 'ready' as const, commit: COMMIT }))),
    listTree: vi.fn((): Promise<DefinitionsTreeResult> =>
      Promise.resolve(
        script.tree ?? {
          status: 'listed',
          entries: script.entries ?? [],
          truncated: script.truncated ?? false,
        },
      ),
    ),
    readFiles: vi.fn((_commit: string, paths: readonly string[]): Promise<DefinitionsFilesResult> =>
      Promise.resolve(
        script.readFiles ?? {
          status: 'read',
          files: paths.map((path) =>
            path in texts
              ? {
                  path,
                  status: 'found' as const,
                  text: texts[path]!,
                  size: texts[path]!.length,
                  binary: false,
                }
              : { path, status: 'missing' as const, size: 0 as const },
          ),
        },
      ),
    ),
    readBlobs: vi.fn((_commit: string, paths: readonly string[]): Promise<DefinitionsBlobsResult> =>
      Promise.resolve(
        script.readBlobs ?? {
          status: 'read',
          files: paths.map((path) =>
            path in bytes
              ? { path, status: 'found' as const, bytes: bytes[path]! }
              : { path, status: 'missing' as const },
          ),
        },
      ),
    ),
    blobIds: vi.fn(() => Promise.reject(new Error('not used'))),
  } satisfies DefinitionsRepositoryReads;
  return fake;
}

export const TWO_SKILLS: Script = {
  entries: [
    file('skills/lint/SKILL.md', 60),
    file('skills/lint/run.sh', 4, true),
    file('skills/notes/SKILL.md', 60),
  ],
  texts: {
    'skills/lint/SKILL.md': SKILL('lint'),
    'skills/notes/SKILL.md': SKILL('notes'),
  },
  bytes: {
    'skills/lint/SKILL.md': new TextEncoder().encode(SKILL('lint')),
    'skills/lint/run.sh': new TextEncoder().encode('#!/b'),
    'skills/notes/SKILL.md': new TextEncoder().encode(SKILL('notes')),
  },
};
