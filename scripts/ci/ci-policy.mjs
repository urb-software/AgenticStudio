// PR CI policy for `.github/workflows/ci.yml` (Epic #8 decision 6, Issue #15).
//
//   EVENT_NAME=pull_request node scripts/ci/ci-policy.mjs classify < changed-files.txt
//     # prints `code=true|false` and `deploy_server=true|false`
//   NEEDS='<toJSON(needs)>' node scripts/ci/ci-policy.mjs required # exits 1 unless the PR may pass
//
// Unit tests: `node --test "scripts/ci/*.test.mjs"`.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Docs-only paths: `docs/**`, root `*.md` and `.claude/skills/**`. Everything else, including any
 * `.github/**`, config, tooling, script or test file, runs every code job.
 */
const DOCS_ONLY = [/^docs\//, /^[^/]+\.md$/, /^\.claude\/skills\//];

/**
 * Paths `deploy:server` tests: `deploy/`, the production images and Compose files, the environment
 * controller, the agent worker, the preview hostname rule the Compose test checks, the root manifest,
 * lockfile, workspace file and pnpm settings, and the CI workflow, actions and policy.
 */
const DEPLOY_SERVER_PATHS = [
  /^deploy\//,
  /(^|\/)([^/]*\.)?Dockerfile[^/]*$/,
  /(^|\/)(docker-)?compose[^/]*\.ya?ml$/,
  /^apps\/environment-controller\//,
  /^apps\/agent-worker\//,
  /(^|\/)\.dockerignore$/,
  /^apps\/api\/src\/modules\/environments\/domain\/value-objects\/preview-hostname\.ts$/,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /(^|\/)\.npmrc$/,
  /^\.github\/(workflows|actions)\//,
  /^scripts\/ci\/ci-policy\.mjs$/,
];

/** Jobs skipped for a docs-only change and required to succeed for any other change. */
export const CODE_JOBS = [
  'quality-api',
  'quality-web',
  'architecture-api',
  'architecture-web',
  'architecture-monorepo',
  'test-api',
  'test-web',
  'test-contracts',
  'e2e-smoke',
  'security',
  'quality-agent-worker',
  'test-agent-worker',
  'quality-environment-controller',
  'test-environment-controller',
  'deploy-server',
];

/**
 * @param {string[]} files repository-relative paths changed by the PR (both sides of a rename)
 * @returns {{ docsOnly: boolean, codeFiles: string[] }} an empty list is not docs-only (fail safe)
 */
export function classifyChanges(files) {
  const changed = files.map((file) => file.trim()).filter(Boolean);
  const codeFiles = changed.filter((file) => !DOCS_ONLY.some((pattern) => pattern.test(file)));
  return { docsOnly: changed.length > 0 && codeFiles.length === 0, codeFiles };
}

/**
 * Whether `deploy:server` must run: always outside a pull request (a push to `dev`), and for a pull
 * request when it changes a path the job tests (or reports no changed file: fail safe).
 * @param {string} event the GitHub event name
 * @param {string[]} files repository-relative paths changed by the PR
 * @returns {{ required: boolean, files: string[] }} `files` are the changed paths that require it
 */
export function deployServerRequired(event, files) {
  if (event !== 'pull_request') return { required: true, files: [] };
  const changed = files.map((file) => file.trim()).filter(Boolean);
  const matching = changed.filter((file) => DEPLOY_SERVER_PATHS.some((p) => p.test(file)));
  return { required: changed.length === 0 || matching.length > 0, files: matching };
}

/**
 * Decides `ci:required` from the GitHub Actions `needs` context.
 * @param {Record<string, { result?: string, outputs?: Record<string, string> }>} needs
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function evaluateRequired(needs) {
  const changes = needs.changes;
  if (changes?.result !== 'success') {
    return { ok: false, problems: [`changes: ${changes?.result ?? 'missing'} (expected success)`] };
  }
  const code = changes.outputs?.code;
  if (code !== 'true' && code !== 'false') {
    return { ok: false, problems: ['changes: no `code` classification output'] };
  }
  const deployServer = changes.outputs?.deploy_server;
  if (code === 'true' && deployServer !== 'true' && deployServer !== 'false') {
    return { ok: false, problems: ['changes: no `deploy_server` decision output'] };
  }
  const problems = CODE_JOBS.flatMap((job) => {
    const result = needs[job]?.result ?? 'missing';
    // deploy:server may be skipped only when the policy said so; everything else must succeed.
    const allowed =
      code === 'false'
        ? ['skipped']
        : job === 'deploy-server' && deployServer === 'false'
          ? ['success', 'skipped']
          : ['success'];
    return allowed.includes(result) ? [] : [`${job}: ${result} (expected ${allowed.join(' or ')})`];
  });
  const unknown = Object.keys(needs).filter((job) => job !== 'changes' && !CODE_JOBS.includes(job));
  problems.push(...unknown.map((job) => `${job}: not in the CI policy (add it to CODE_JOBS)`));
  return { ok: problems.length === 0, problems };
}

function main([command]) {
  if (command === 'classify') {
    const event = process.env.EVENT_NAME ?? '';
    if (event !== 'pull_request') {
      console.error(`Event ${event || '(none)'}: every job runs, including deploy:server.`);
      console.log('code=true\ndeploy_server=true');
      return 0;
    }
    const files = readFileSync(0, 'utf8').split('\n');
    const { docsOnly, codeFiles } = classifyChanges(files);
    const deploy = deployServerRequired(event, files);
    const list = (names) => names.slice(0, 20).join('\n  ') || '(no changed files reported)';
    console.error(
      docsOnly
        ? 'Docs-only change: code jobs are skipped.'
        : `Code jobs run. Files outside the docs-only paths (first 20):\n  ${list(codeFiles)}`,
    );
    console.error(
      deploy.required
        ? `deploy:server runs. Files it tests (first 20):\n  ${list(deploy.files)}`
        : 'deploy:server is skipped: no changed file is one it tests.',
    );
    console.log(`code=${!docsOnly}\ndeploy_server=${deploy.required}`);
    return 0;
  }
  if (command === 'required') {
    const { ok, problems } = evaluateRequired(JSON.parse(process.env.NEEDS ?? '{}'));
    console.log(ok ? 'ci:required passed.' : `ci:required FAILED:\n  ${problems.join('\n  ')}`);
    return ok ? 0 : 1;
  }
  console.error('Usage: ci-policy.mjs classify|required');
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main(process.argv.slice(2));
}
