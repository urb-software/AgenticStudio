import {
  PROVIDER_NAMES,
  type RunCheck,
  type RunDelivery,
  type RunPayload,
  type RunStepResult,
  runStepResultSchema,
} from '@agentic-studio/contracts';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { posix } from 'node:path';
import {
  GIT_TIMEOUTS,
  GitCommandError,
  type GitOptions,
  type GitRunner,
  REMOTE_GIT_TRANSPORTS,
  SAFE_DIFF_FLAGS,
  WORKER_GIT_TRANSPORTS,
} from './git.js';
import {
  GitHubPullRequests,
  parseGitHubRemote,
  type PullRequestClient,
  PullRequestFailedError,
} from './github.js';
import { printable } from './agent-definition/bring-up-to-date.js';
import { neutralizeClosingWords } from './closing-words.js';
import { isRunBranchOf } from './run-branch.js';
import { composeProjectName, runDirectories } from './run-layout.js';
import { studioPathspecs } from './studio-paths.js';
import { diffBaseOf, onBranch, type PreparedRun, readRunFile } from './working-copy.js';

/**
 * Commits what the agent left (never a Studio-placed file), pushes exactly the Run branch and
 * opens a draft pull request as the Agent account.
 */

/** The delivery could not be completed; `detail` says why and what to check (no token, no path). */
export class DeliveryFailedError extends Error {
  /**
   * @param branchPushed the Run branch was already pushed when the delivery failed (the pull
   * request could not be opened): a cancelled Run records it.
   */
  constructor(
    readonly detail: string,
    readonly branchPushed = false,
    /** With `branchPushed`: the commit the push left the remote Run branch at. */
    readonly pushedCommit?: string,
  ) {
    super(detail);
    this.name = 'DeliveryFailedError';
  }
}

/** The delivery port of the worker loop: {@link Deliveries} in production. */
export interface DeliveryPort {
  /**
   * After a `done` Run step: keeps the agent's result for a delivery retry, and commits what is
   * left uncommitted on the Run branch as the Agent account, leaving out every Studio-placed
   * path. Throws {@link DeliveryFailedError}.
   */
  commit(
    prepared: PreparedRun,
    run: RunPayload,
    result: RunStepResult,
    signal: AbortSignal,
  ): Promise<void>;
  /**
   * After a `done` Phase that hands the Working copy on: keeps the agent's result beside it, so a
   * delivery asked for at a Checkpoint can write the pull request from it. Commits nothing.
   */
  keep(prepared: PreparedRun, result: RunStepResult): Promise<void>;
  /**
   * Pushes the Run branch and opens (or reuses) its draft pull request; `none` when it has no
   * commits beyond the start commit. With a recorded `pullRequestNumber` it delivers to that
   * one only, refused before the push when it is no longer open. Throws {@link DeliveryFailedError}.
   */
  deliver(
    prepared: PreparedRun,
    run: RunPayload,
    result: RunStepResult,
    signal: AbortSignal,
  ): Promise<RunDelivery>;
  /**
   * For a delivery retry: the Run's Working copy and the agent's kept result. Throws
   * {@link DeliveryFailedError} ("Working copy no longer exists") when they are gone.
   */
  locate(run: RunPayload): Promise<{ prepared: PreparedRun; result: RunStepResult }>;
}

export interface DeliveriesOptions {
  /** Absolute directory of the caches and the Runs' directories. */
  dataDir: string;
  git: GitRunner;
  /** The Agent account's Git identity, the author and committer of the worker's commit. */
  agentGitName: string;
  agentGitEmail: string;
  /** A development or test worker: `file://` fixture remotes are delivered too. */
  allowFileRemotes: boolean;
  /** The Agent account on GitHub: its token (when configured) and the REST API's base URL. */
  github: { token?: string; apiUrl: string };
  /**
   * The Git blob ids of the files of the Run's agent folder and skills (non-empty files only),
   * each with its path in its folder. A commit that holds one of them is never pushed. Asked only for a
   * definitions agent; a failure fails the delivery before the push.
   */
  agentFolderBlobs?: (run: RunPayload, signal: AbortSignal) => Promise<ReadonlyMap<string, string>>;
  /** Test seam: most bytes of the added-objects list read for that check (default 8 MiB). */
  agentFilesScanMaxBytes?: number;
  /** Builds the pull request client (default: {@link GitHubPullRequests}). */
  pullRequests?: (github: { token: string; apiUrl: string }) => PullRequestClient;
  logger: { error(message: string): void };
}

/** Most of the list of added objects read for the check of the agent's files, in bytes. */
const AGENT_FILES_SCAN_MAX_BYTES = 8 * 1024 * 1024;

/** The check of the agent's files could not be completed: nothing is pushed unchecked. */
function unchecked(reason: string): DeliveryFailedError {
  return new DeliveryFailedError(
    `The agent's files could not be checked against the Run branch, so nothing was pushed: ${reason} Retry the delivery.`,
  );
}

/** Longest first line of the worker's commit message. */
const SUBJECT_MAX_LENGTH = 72;
const SUBJECT_PREFIX = 'agent: ';
/** GitHub's limits for a pull request's title and description. */
const TITLE_MAX_LENGTH = 256;
const BODY_MAX_LENGTH = 65_536;
/** Most checks listed in the footer; the rest are counted. */
const FOOTER_CHECKS_MAX = 50;

export const NO_WORKING_COPY = 'Working copy no longer exists';

/**
 * Every Git command goes through the hardened {@link GitRunner}; the push is one ref, never
 * `--force`, and the token reaches Git only as an HTTPS `http.extraHeader`, never SSH or argv.
 */
export class Deliveries implements DeliveryPort {
  constructor(private readonly options: DeliveriesOptions) {}

  async keep(prepared: PreparedRun, result: RunStepResult): Promise<void> {
    await writeFile(
      runDirectories(this.options.dataDir, prepared.runId).resultFile,
      `${JSON.stringify(result)}\n`,
      { mode: 0o600 },
    );
  }

  async commit(
    prepared: PreparedRun,
    run: RunPayload,
    result: RunStepResult,
    signal: AbortSignal,
  ): Promise<void> {
    const { git } = this.options;
    await this.keep(prepared, result);
    const local = this.local(prepared, signal);
    // A merge still open is never committed (`add --all` would mark conflicted files resolved,
    // markers included): the worker completes or aborts it first.
    const mergeOpen = await git
      .run(['rev-parse', '--verify', '--quiet', 'MERGE_HEAD^{commit}'], local)
      .then(() => true)
      .catch((error: unknown) => {
        if (error instanceof GitCommandError && error.reason === 'exit') return false;
        throw error;
      });
    if (mergeOpen) {
      throw new DeliveryFailedError(
        'A merge is still open in the Working copy, so nothing was committed or pushed. Bring the ' +
          'branch up to date again, or look at the Working copy on the agent side.',
      );
    }
    // Any unmerged path (cherry-pick, revert or stash that conflicted) is refused likewise.
    const unmerged = await git.run(
      ['diff', ...SAFE_DIFF_FLAGS, '--name-only', '--diff-filter=U', '-z'],
      local,
    );
    if (unmerged.length > 0) {
      throw new DeliveryFailedError(
        'The Working copy has files with unresolved conflicts, so nothing was committed or pushed. ' +
          'Look at the Working copy on the agent side.',
      );
    }
    const status = await git.run(['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
      ...local,
      noOptionalLocks: true,
    });
    if (status.length === 0) return;
    const head = await git
      .run(['symbolic-ref', '--quiet', 'HEAD'], local)
      .then((ref) => ref.trim())
      .catch(() => '');
    if (head !== `refs/heads/${prepared.runBranch}`) {
      throw new DeliveryFailedError(
        `The Working copy is not on the Run branch ${prepared.runBranch} and has uncommitted ` +
          'changes, so they cannot be committed. Look at the Working copy on the agent side.',
      );
    }
    await this.gitStep('committing what the agent left', async () => {
      await git.run(['add', '--all'], local);
      const studioPaths = await this.studioPathspecs(prepared, run);
      // Never staged, even if the agent forced them in (an empty list would reset everything).
      if (studioPaths.length > 0) {
        await git.run(['reset', '--quiet', 'HEAD', '--', ...studioPaths], local);
      }
      const staged = await git
        .run(['diff', ...SAFE_DIFF_FLAGS, '--cached', '--quiet'], local)
        .then(() => false)
        .catch((error: unknown) => {
          if (error instanceof GitCommandError && error.exitCode === 1) return true;
          throw error;
        });
      if (!staged) return;
      await git.run(
        [
          'commit',
          '--quiet',
          '--no-verify',
          '--cleanup=whitespace',
          '-m',
          commitMessage(result, run.task),
        ],
        {
          ...local,
          // The Agent account, whatever the agent set in the Working copy's own config.
          config: [
            ['user.name', this.options.agentGitName],
            ['user.email', this.options.agentGitEmail],
            ['commit.gpgSign', 'false'],
          ],
        },
      );
    });
  }

  async deliver(
    prepared: PreparedRun,
    run: RunPayload,
    result: RunStepResult,
    signal: AbortSignal,
  ): Promise<RunDelivery> {
    const { git } = this.options;
    const local = this.local(prepared, signal);
    const branchRef = `refs/heads/${prepared.runBranch}`;
    const range = `${diffBaseOf(prepared)}..${branchRef}`;
    const count = await git
      .run(['rev-list', '--count', range, '--'], local)
      .then((output) => Number.parseInt(output.trim(), 10))
      .catch((error: unknown) => {
        if (error instanceof GitCommandError && error.reason === 'aborted') throw error;
        throw new DeliveryFailedError(
          `The Run branch ${prepared.runBranch} no longer exists in the Working copy.`,
        );
      });
    if (count === 0) return { outcome: 'none' };

    const studioPaths = await this.studioPathspecs(prepared, run);
    if (studioPaths.length > 0) {
      const touched = await git.run(
        ['log', '--no-renames', '--format=', '--name-only', range, '--', ...studioPaths],
        local,
      );
      const path = touched.split('\n').find((line) => line.trim() !== '');
      if (path) {
        throw new DeliveryFailedError(
          `A commit on the Run branch contains ${path.trim()}, a file Studio placed in the ` +
            'Working copy; it is never pushed. Remove it from the Run branch on the agent side, ' +
            'then retry the delivery.',
        );
      }
    }

    await this.assertNoAgentFiles(run, range, local, signal);

    const target = parseGitHubRemote(run.repository.remoteUrl, this.options.allowFileRemotes);
    if (!target) {
      throw new DeliveryFailedError(
        'Git host not supported: delivery works only for GitHub repositories. The Run branch stays in the Working copy.',
      );
    }
    const token = this.options.github.token;
    if (!token) {
      throw new DeliveryFailedError(
        'Agent account not configured on the agent worker: set STUDIO_AGENT_GITHUB_TOKEN in ' +
          "the agent worker's .env, restart it, then retry the delivery.",
      );
    }

    const client = (this.options.pullRequests ?? defaultPullRequests)({
      token,
      apiUrl: this.options.github.apiUrl,
    });
    // A Run delivers to at most one pull request: the recorded one must still be open, else the
    // delivery stops before anything is pushed.
    const recorded = run.pullRequestNumber;
    if (recorded !== undefined) {
      const state = await this.pullRequestCall(run, () =>
        client.get({ owner: target.owner, repo: target.repo, number: recorded }, signal),
      );
      if (state.state !== 'open') {
        throw new DeliveryFailedError(
          `The run's pull request #${recorded} is ${state.merged ? 'merged' : 'closed'} on ` +
            'GitHub, so nothing was pushed. Start a new run for further changes.',
        );
      }
    }

    const pushedCommit = await this.push(prepared, run, target.transport, token, signal);

    // A pull request Studio opens refers to the Run's Issue; one that exists is never given the
    // reference, only its words are made safe.
    const content = pullRequestContent(run, prepared, result);
    const opening = pullRequestContent(run, prepared, result, { reference: true });
    // Only what the agent gave replaces the old text; a title alone keeps the description (whose
    // footer is Studio's).
    const update = result.pullRequest?.body.trim() ? content : { title: content.title };
    const pushed = { branchPushed: true, pushedCommit };
    if (recorded !== undefined) {
      // Repeated delivery: the same pull request; new text only when the agent gave it.
      const state = await this.pullRequestCall(
        run,
        async () => {
          if (result.pullRequest) {
            await client.update(
              { owner: target.owner, repo: target.repo, number: recorded, ...update },
              signal,
            );
          }
          return client.get({ owner: target.owner, repo: target.repo, number: recorded }, signal);
        },
        pushed,
      );
      return {
        outcome: 'delivered',
        pullRequest: { url: state.url, number: state.number },
        pushedCommit,
      };
    }
    const opened = await this.pullRequestCall(
      run,
      async () => {
        const pull = await client.openDraft(
          {
            owner: target.owner,
            repo: target.repo,
            head: prepared.runBranch,
            base: run.integrationBranch,
            ...opening,
          },
          signal,
        );
        if (pull.reused && result.pullRequest) {
          await client.update(
            { owner: target.owner, repo: target.repo, number: pull.number, ...update },
            signal,
          );
        }
        return pull;
      },
      pushed,
    );
    return {
      outcome: 'delivered',
      pullRequest: { url: opened.url, number: opened.number },
      pushedCommit,
    };
  }

  /** A pull request call; a refusal becomes a {@link DeliveryFailedError} naming what was pushed. */
  private async pullRequestCall<T>(
    run: RunPayload,
    call: () => Promise<T>,
    pushed?: { branchPushed: boolean; pushedCommit: string },
  ): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof PullRequestFailedError) {
        this.options.logger.error(`Delivery of run ${run.runId}: ${error.message}`);
        throw new DeliveryFailedError(
          error.message,
          pushed?.branchPushed ?? false,
          pushed?.pushedCommit,
        );
      }
      throw error;
    }
  }

  async locate(run: RunPayload): Promise<{ prepared: PreparedRun; result: RunStepResult }> {
    // The Run branch and start commit come from Studio, never from `run.json`, which the agent
    // could rewrite.
    if (run.kind !== 'deliver' || run.runBranch === undefined) {
      throw new DeliveryFailedError('Studio sent no recorded Run branch for this delivery.');
    }
    const paths = runDirectories(this.options.dataDir, run.runId);
    const runFile = await readRunFile(paths.runFile);
    const repo = await stat(paths.repoDir).then(
      (stats) => stats.isDirectory(),
      () => false,
    );
    if (!runFile || runFile.runId !== run.runId || runFile.projectId !== run.projectId || !repo) {
      throw new DeliveryFailedError(`${NO_WORKING_COPY}: retention or a clean-up removed it.`);
    }
    // Only the recorded Run branch is delivered, from a Working copy that has it checked out.
    if (!(await onBranch(this.options.git, paths.repoDir, run.runBranch, this.options.dataDir))) {
      throw new DeliveryFailedError(
        `The Working copy is not on its Run branch ${run.runBranch}. Look at the Working copy ` +
          'on the agent side, then retry the delivery.',
      );
    }
    const saved = await readFile(paths.resultFile, 'utf8')
      .then((text) => runStepResultSchema.safeParse(JSON.parse(text)))
      .catch(() => null);
    if (!saved?.success || saved.data.outcome !== 'done') {
      throw new DeliveryFailedError(
        "The agent's result for this Run is no longer beside its Working copy, so the pull " +
          'request cannot be written.',
      );
    }
    return {
      prepared: {
        runId: run.runId,
        runDir: paths.runDir,
        repoDir: paths.repoDir,
        runBranch: run.runBranch,
        startCommit: run.startCommit.toLowerCase(),
        ...(run.mergedIntegrationCommit === undefined
          ? {}
          : { diffBase: run.mergedIntegrationCommit }),
        env: { COMPOSE_PROJECT_NAME: composeProjectName(run.runId) },
      },
      result: saved.data,
    };
  }

  /**
   * `git push -- <remote> <Run branch>:<Run branch>`: the one command that leaves the host. It runs
   * from `push.git` (no templates or user config, only the Run branch), so the agent-writable
   * `.git/config` never applies; HTTPS skips global config and scopes its header to github.com.
   */
  private async push(
    prepared: PreparedRun,
    run: RunPayload,
    transport: 'https' | 'ssh' | 'file',
    token: string,
    signal: AbortSignal,
  ): Promise<string> {
    const { git, dataDir } = this.options;
    if (!isRunBranchOf(prepared.runBranch, run)) {
      throw new DeliveryFailedError(
        `Refusing to push ${prepared.runBranch}: it is not a Run branch of this Run.`,
      );
    }
    const remoteUrl = run.repository.remoteUrl;
    const ref = `refs/heads/${prepared.runBranch}`;
    const pushDir = posix.join(prepared.runDir, 'push.git');
    const local = { cwd: prepared.runDir, timeoutMs: GIT_TIMEOUTS.local, signal, ceiling: dataDir };
    // No templates and no user config for making and filling push.git.
    const isolated = { ...local, userConfig: false as const };
    await rm(pushDir, { recursive: true, force: true });
    let pushedTip = '';
    try {
      await this.gitStep('handing the Run branch to the push', async () => {
        const tip = (
          await git.run(['rev-parse', '--verify', `${ref}^{commit}`], this.local(prepared, signal))
        ).trim();
        await git.run(['init', '--quiet', '--bare', '--template=', pushDir], isolated);
        await git.run(['fetch', '--quiet', '--no-tags', prepared.repoDir, `+${ref}:${ref}`], {
          ...isolated,
          cwd: pushDir,
          transports: ['file'],
        });
        const fetched = (
          await git.run(['rev-parse', '--verify', ref], { ...local, cwd: pushDir })
        ).trim();
        if (fetched !== tip) throw new GitCommandError('fetch', null, 'Run branch moved', 'exit');
        pushedTip = fetched;
      });
      await git.run(['push', '--', remoteUrl, `${ref}:${ref}`], {
        ...local,
        cwd: pushDir,
        scope: 'remote',
        timeoutMs: GIT_TIMEOUTS.network,
        transports: this.options.allowFileRemotes ? WORKER_GIT_TRANSPORTS : REMOTE_GIT_TRANSPORTS,
        ...(transport === 'https' ? { userConfig: false as const } : {}),
        config: [
          ['push.followTags', 'false'],
          ['push.gpgSign', 'false'],
          ['push.recurseSubmodules', 'no'],
          // The Agent account for this one HTTPS push only: in the environment, never argv
          // or a config file, and only for github.com.
          ...(transport === 'https'
            ? [
                [
                  'http.https://github.com/.extraHeader',
                  `Authorization: Basic ${basicCredentials(token)}`,
                ] as const,
              ]
            : []),
        ],
      });
    } catch (error) {
      if (error instanceof DeliveryFailedError) throw error;
      if (!(error instanceof GitCommandError) || error.reason === 'aborted') throw error;
      this.options.logger.error(
        `Delivery of run ${prepared.runId}: ${error.message}: ${error.stderr.trim()}`,
      );
      if (/\[rejected\]|non-fast-forward|fetch first/.test(error.stderr)) {
        throw new DeliveryFailedError(
          `Pushing the Run branch was refused: ${prepared.runBranch} on the remote has commits ` +
            'this Run does not have. Check who else pushed to it (Studio never force-pushes).',
        );
      }
      if (/protected branch|GH006/i.test(error.stderr)) {
        throw new DeliveryFailedError(
          `Pushing the Run branch was refused by branch protection. Check the protection rules ` +
            `that match ${prepared.runBranch}.`,
        );
      }
      throw new DeliveryFailedError(
        `Pushing the Run branch failed (${error.message}). Check that the Agent account can ` +
          'push to the repository (its token or SSH key on the agent worker), branch ' +
          'protection and the network; the agent worker log has the details.',
      );
    } finally {
      await rm(pushDir, { recursive: true, force: true });
    }
    return pushedTip;
  }

  /**
   * The agent's files are Studio's, never the Repository's: no commit of the Run branch may hold a
   * file with the content of one of them (compared by blob id, so a copy under any name or path
   * is found, also in a commit a later one reverted).
   */
  private async assertNoAgentFiles(
    run: RunPayload,
    range: string,
    local: GitOptions,
    signal: AbortSignal,
  ): Promise<void> {
    const placed = this.options.agentFolderBlobs;
    if (!placed || run.agent.source !== 'definitions') return;
    let blobs: ReadonlyMap<string, string>;
    try {
      blobs = await placed(run, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      throw unchecked(error instanceof Error ? error.message.slice(0, 300) : 'Unknown error.');
    }
    if (blobs.size === 0) return;
    // Every object the branch adds beyond its base, merge commits included; a blob in more than
    // one place is listed once, with one of its paths.
    const limit = this.options.agentFilesScanMaxBytes ?? AGENT_FILES_SCAN_MAX_BYTES;
    let listing: string;
    try {
      listing = await this.options.git.run(['rev-list', '--objects', range, '--'], {
        ...local,
        maxStdout: limit,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw unchecked('Git could not list what the Run branch added.');
    }
    // The process runner drops what passes its bound without a word: a full buffer may be a cut.
    if (listing.length >= limit) {
      throw unchecked('The Run branch added too many changes to check.');
    }
    for (const line of listing.split('\n')) {
      const space = line.indexOf(' ');
      const id = space === -1 ? line : line.slice(0, space);
      const agentPath = blobs.get(id);
      if (agentPath !== undefined) {
        throw new DeliveryFailedError(
          `A commit on the Run branch contains ${printable(line.slice(space + 1))}, a copy of the ` +
            `agent's file ${printable(agentPath)}; Studio never pushes the agent's files. Remove it ` +
            'from the Run branch on the agent side, then retry the delivery.',
        );
      }
    }
  }

  private studioPathspecs(prepared: PreparedRun, run: RunPayload): Promise<string[]> {
    return studioPathspecs(this.options.dataDir, prepared, run);
  }

  private local(prepared: PreparedRun, signal: AbortSignal): GitOptions {
    return {
      cwd: prepared.repoDir,
      timeoutMs: GIT_TIMEOUTS.local,
      signal,
      ceiling: this.options.dataDir,
    };
  }

  /** Runs Git steps; a Git failure becomes a clear {@link DeliveryFailedError}. */
  private async gitStep(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof GitCommandError) || error.reason === 'aborted') throw error;
      this.options.logger.error(`Delivery failed while ${what}: ${error.message}: ${error.stderr}`);
      throw new DeliveryFailedError(
        `Delivery failed while ${what} (${error.message}). The agent worker log has the details.`,
      );
    }
  }
}

function defaultPullRequests(github: { token: string; apiUrl: string }): PullRequestClient {
  return new GitHubPullRequests(github);
}

/** `x-access-token:<token>` for HTTP Basic: what GitHub accepts for Git over HTTPS. */
function basicCredentials(token: string): string {
  return Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
}

function firstLine(text: string): string {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

/** At most `max` characters, never ending in half a surrogate pair. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

/** `agent: <first line of the summary>` (at most 72 characters), then the summary. */
export function commitMessage(result: RunStepResult, task: string): string {
  const headline = firstLine(result.summary) || firstLine(task) || 'Changes made by the agent';
  const subject = `${SUBJECT_PREFIX}${cut(headline, SUBJECT_MAX_LENGTH - SUBJECT_PREFIX.length)}`;
  const summary = result.summary.trim();
  return summary ? `${subject}\n\n${summary}` : subject;
}

const CHECK_LABELS: Record<RunCheck['result'], string> = {
  passed: 'passed',
  failed: 'failed',
  not_run: 'not run',
};

/** A check name on one line, safe inside inline code. */
function checkName(name: string): string {
  return `\`${name.replace(/[`\r\n]+/g, ' ').trim()}\``;
}

/**
 * The pull request's title and description: the agent's own, or a title from the Task and the
 * summary as description, a notice first when checks failed, and Studio's fixed footer last.
 * A Run with an Issue never has a word that closes it: every closing word before an Issue
 * reference becomes `Refs`, and with `reference` (a pull request Studio opens) the description
 * starts with `Refs #n`, the number of Studio's record of the Run.
 */
export function pullRequestContent(
  run: RunPayload,
  prepared: PreparedRun,
  result: RunStepResult,
  options: { reference?: boolean } = {},
): { title: string; body: string } {
  const safe = run.issue == null ? (text: string) => text : neutralizeClosingWords;
  const reference =
    run.issue != null && options.reference === true ? `Refs #${run.issue.number}\n\n` : '';
  const title = cut(
    result.pullRequest?.title.trim() || firstLine(run.task) || `Agent run ${run.runId.slice(0, 8)}`,
    TITLE_MAX_LENGTH,
  );
  const checks = result.checks ?? [];
  const failing = checks.filter((check) => check.result === 'failed');
  const notice =
    failing.length > 0
      ? safe(
          `> **Failing checks:** the agent reported that ${failing.length === 1 ? 'this check' : 'these checks'} failed: ` +
            `${failing
              .slice(0, FOOTER_CHECKS_MAX)
              .map((check) => checkName(check.name))
              .join(', ')}.\n\n`,
        )
      : '';
  const listed = checks
    .slice(0, FOOTER_CHECKS_MAX)
    .map((check) => `  - ${CHECK_LABELS[check.result]}: ${checkName(check.name)}`);
  if (checks.length > FOOTER_CHECKS_MAX) {
    listed.push(`  - and ${checks.length - FOOTER_CHECKS_MAX} more`);
  }
  const footer = safe(
    [
      '',
      '---',
      '',
      '_Delivered by AI Agent Studio._',
      '',
      `- Run: \`${run.runId}\``,
      `- Provider: ${PROVIDER_NAMES[run.provider]}`,
      `- Start commit: \`${prepared.startCommit}\``,
      checks.length > 0 ? '- Checks, as the agent reported them:' : '- Checks: none reported',
      ...listed,
    ].join('\n'),
  );
  const room = BODY_MAX_LENGTH - reference.length - notice.length - footer.length - 1;
  // An empty description from the agent falls back to the summary, like a missing one.
  const description = safe(
    result.pullRequest?.body.trim() ? result.pullRequest.body : result.summary,
  );
  const shortened = description.length > room ? `${cut(description, room - 2)}\n…` : description;
  return { title, body: `${reference}${notice}${shortened.trimEnd()}\n${footer}` };
}
