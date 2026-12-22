import {
  MAX_FILE_BYTES,
  RUN_SKILLS_MAX_BYTES,
  SKILLS_DIRECTORY,
} from '@agentic-studio/agent-definitions';
import { Inject, Injectable } from '@nestjs/common';
import {
  DEFINITIONS_REPOSITORY_READS,
  type DefinitionsRepositoryReads,
} from '../../../../projects/contracts/index.js';
import {
  RUN_SKILLS_UNAVAILABLE,
  RUN_SKILLS_UNREADABLE,
  runSkillsUnavailable,
  type RunSkillsReadFailure,
} from '../../run-skills-failure.js';
import { type SkillView, SkillsReader } from '../../skills-reader.js';

/** One file of a skill as stored in Git, relative to the skill's folder. */
export interface ReadRunSkillFilesFile {
  path: string;
  executable: boolean;
  content: Uint8Array;
}

export interface ReadRunSkillFilesInput {
  /** The Run's recorded skill names, in its order. */
  names: readonly string[];
  /** The Run's recorded commit. */
  commit: string;
}

/**
 * `omitted` names the skills left out because those before them already used the Run's byte
 * budget; they are not in `skills`.
 */
export type ReadRunSkillFilesResult =
  | {
      status: 'found';
      skills: { name: string; files: ReadRunSkillFilesFile[] }[];
      omitted: string[];
    }
  | RunSkillsReadFailure;

/**
 * The files of the skills a Run recorded, read at the commit it recorded and judged by the shared
 * validation, within the Run's byte budget. The caller names the skills and the commit from the
 * Run's record; nothing here looks at the last fetched commit.
 */
@Injectable()
export class ReadRunSkillFilesHandler {
  constructor(
    private readonly skills: SkillsReader,
    @Inject(DEFINITIONS_REPOSITORY_READS)
    private readonly definitionsRepository: DefinitionsRepositoryReads,
  ) {}

  async execute(input: ReadRunSkillFilesInput): Promise<ReadRunSkillFilesResult> {
    const { commit } = input;
    const judged = await this.skills.judgeNamed(input.names, commit);
    if (judged.status !== 'found') return judged;
    if (judged.views.length === 0) return { status: 'found', skills: [], omitted: [] };

    // Skills are taken in the order named while their files stay within the Run's budget; the first
    // that does not fit and every skill after it are left out.
    const taken: SkillView[] = [];
    let total = 0;
    for (const view of judged.views) {
      const size = view.files.reduce((sum, item) => sum + item.size, 0);
      if (total + size > RUN_SKILLS_MAX_BYTES) break;
      total += size;
      taken.push(view);
    }
    const omitted = judged.views.slice(taken.length).map((view) => view.name);
    if (taken.length === 0) return { status: 'found', skills: [], omitted };

    const tree = await this.definitionsRepository.listTree(commit, { directory: SKILLS_DIRECTORY });
    if (tree.status !== 'listed') return runSkillsUnavailable(tree.status);
    const executable = new Set(
      tree.entries.filter((item) => item.executable).map((item) => item.path),
    );
    const listedPaths = new Set(tree.entries.map((item) => item.path));

    const skills: { name: string; files: ReadRunSkillFilesFile[] }[] = [];
    for (const view of taken) {
      const prefix = `${SKILLS_DIRECTORY}/${view.name}/`;
      const paths = view.files.map((item) => item.path).sort();
      // A cut listing may lack the mode of a file: it is not guessed.
      if (tree.truncated && paths.some((path) => !listedPaths.has(`${prefix}${path}`))) {
        return RUN_SKILLS_UNREADABLE;
      }
      const blobs = await this.definitionsRepository.readBlobs(
        commit,
        paths.map((path) => `${prefix}${path}`),
        MAX_FILE_BYTES,
      );
      if (blobs.status !== 'read') return runSkillsUnavailable(blobs.status);
      if (blobs.files.length !== paths.length) return RUN_SKILLS_UNAVAILABLE;
      const files: ReadRunSkillFilesFile[] = [];
      for (const [index, path] of paths.entries()) {
        const blob = blobs.files[index];
        if (blob?.status !== 'found') return RUN_SKILLS_UNAVAILABLE;
        files.push({
          path,
          executable: executable.has(`${prefix}${path}`),
          content: blob.bytes,
        });
      }
      skills.push({ name: view.name, files });
    }
    return { status: 'found', skills, omitted };
  }
}
