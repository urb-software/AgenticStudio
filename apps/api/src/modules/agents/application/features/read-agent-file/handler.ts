import { MAX_FILE_BYTES } from '@agentic-studio/agent-definitions';
import { Inject, Injectable } from '@nestjs/common';
import {
  DEFINITIONS_REPOSITORY_READS,
  type DefinitionsRepositoryReads,
} from '../../../../projects/contracts/index.js';

export interface ReadAgentFileInput {
  /** A safe relative path, which the entry point checks. */
  path: string;
  /** Full commit id; the last fetched commit when omitted. */
  commit?: string;
}

export type AgentFileContent =
  | { kind: 'text'; content: string }
  | { kind: 'binary'; size: number }
  | { kind: 'too_large'; size: number };

/**
 * `not_found`: no regular file at the path (a link, a submodule and a folder are none), or no
 * commit to read. `commit_missing`: the Clone holds no such commit. `unreadable`: the Clone
 * cannot be read here (not Linux, or Git failed).
 */
export type ReadAgentFileResult =
  | { status: 'read'; commit: string; path: string; content: AgentFileContent }
  | { status: 'not_found' | 'commit_missing' | 'unreadable' };

/**
 * One file at a commit, for display only: binary when the read says so (a NUL byte or bytes that
 * are not UTF-8), not loaded over the file limit.
 */
@Injectable()
export class ReadAgentFileHandler {
  constructor(
    @Inject(DEFINITIONS_REPOSITORY_READS)
    private readonly definitionsRepository: DefinitionsRepositoryReads,
  ) {}

  async execute(input: ReadAgentFileInput): Promise<ReadAgentFileResult> {
    const commit =
      input.commit ?? (await this.definitionsRepository.current())?.repository?.headSha ?? null;
    if (commit === null) return { status: 'not_found' };

    const read = await this.definitionsRepository.readFiles(commit, [input.path], MAX_FILE_BYTES);
    if (read.status === 'repository_not_ready') return { status: 'not_found' };
    if (read.status === 'commit_missing') return { status: 'commit_missing' };
    if (read.status !== 'read') return { status: 'unreadable' };

    const file = read.files[0];
    if (!file || file.status === 'missing') return { status: 'not_found' };
    const at = { status: 'read' as const, commit, path: input.path };
    if (file.status === 'too_large') {
      return { ...at, content: { kind: 'too_large', size: file.size } };
    }
    return {
      ...at,
      content: file.binary
        ? { kind: 'binary', size: file.size }
        : { kind: 'text', content: file.text },
    };
  }
}
