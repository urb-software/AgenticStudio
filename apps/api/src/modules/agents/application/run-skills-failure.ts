import type { DefinitionsUnavailable } from '../../projects/contracts/index.js';

/** Why the Run's skills cannot be handed out; `problems` name a skill, a code and a path only. */
export type RunSkillsReadFailure =
  | { status: 'invalid'; problems: { skill: string; code: string; path: string }[] }
  | { status: 'unavailable' }
  | { status: 'unreadable' };

export const RUN_SKILLS_UNAVAILABLE = { status: 'unavailable' } as const;
export const RUN_SKILLS_UNREADABLE = { status: 'unreadable' } as const;

/**
 * Only a commit or Clone that is really gone is `unavailable`; a Git failure or a platform that
 * cannot read says nothing about the commit, so it is `unreadable` and can be tried again.
 */
export function runSkillsUnavailable(status: DefinitionsUnavailable): RunSkillsReadFailure {
  return status === 'commit_missing' || status === 'repository_not_ready'
    ? RUN_SKILLS_UNAVAILABLE
    : RUN_SKILLS_UNREADABLE;
}
