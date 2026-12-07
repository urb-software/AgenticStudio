# AI Agent Studio

A private, self-hosted workspace for defining coding agents and skills, orchestrating Claude Code and Codex CLI tasks, reviewing Git changes, and previewing integrated project changes.

> **Status: architecture and SDLC bootstrap.** The documents describe the agreed target design; the application, CI, security controls, and CLI integrations are **not yet implemented**. The repository is built incrementally through GitHub Issues.

## What we are building

An MVP for **one human operator**, supporting the journey:

**Project → Agent/Skills → Workflow/Execution → Logs → Git Review & Approval → Merge to the integration branch → Shared Project Preview**.

Backend: a NestJS modular monolith with six business modules: `projects` (including Git), `agents` (including skills), `workflows`, `executions`, `environments`, `mcp`. A Next.js UI exposes them. Separate worker and environment-controller processes perform constrained operations.

## Tech stack (target)

| Concern | Target |
| --- | --- |
| Language | TypeScript |
| Backend | NestJS, Modular Monolith, Vertical Slices |
| Frontend | Next.js App Router, shadcn/ui |
| Agent execution | Official Claude Code CLI and Codex CLI via a worker and small runner interface (no API/SDK runners in MVP); enabled per provider only after its terms/auth validation passes |
| Persistence | PostgreSQL + Prisma ORM / Prisma Migrate |
| Background jobs | Redis + BullMQ |
| Live updates | REST + Server-Sent Events (SSE) |
| Operator auth | One operator, password login + Redis server-side sessions |
| API schema/client | Zod 4 → `nestjs-zod`/NestJS Swagger → OpenAPI → `@hey-api/openapi-ts` Fetch client |
| Git workflow | Per-agent worktrees, review/approval, per-project integration branch (default `dev`) |
| Runtime | Docker Compose on a VPS, Caddy at the edge |
| Editors | Monaco for definitions, React Flow for workflows |

No GPU required. Outside the initial MVP: advanced sandboxing (microVMs), external-tenant APIs, a full MCP gateway.

## Repository layout (target; `apps/api`, `apps/web`, `apps/agent-worker`, `packages/contracts`, `packages/database`, `packages/testing` and `compose.yaml` exist so far)

```text
apps/
  web/                     # Next.js UI
  api/                     # NestJS modular monolith
  agent-worker/            # Background execution; no Docker socket
  environment-controller/  # Narrow, authorized Compose operations
packages/
  contracts/               # Only when cross-process contracts need extraction
  database/                # Prisma schema, migrations, client factory
  testing/                 # Testcontainers helpers and shared fakes
compose.yaml               # Local development PostgreSQL and Redis
```

## Documentation

- [Agent instructions](AGENTS.md) and [Claude Code entry point](CLAUDE.md)
- Product: [MVP scope](docs/product/mvp.md), [first walking skeleton](docs/product/walking-skeleton.md)
- Architecture: [system](docs/architecture/system.md), [backend](docs/architecture/backend.md), [frontend](docs/architecture/frontend.md)
- Guardrails: [quality & tests](docs/engineering/quality.md), [security](docs/engineering/security.md)
- Deployment: [server setup and isolation boundary checks](docs/engineering/deployment.md)
- Bootstrap: [repository bootstrap and Story 1 readiness](docs/engineering/bootstrap-plan.md), [agent roles](docs/engineering/agent-roles.md)
- SDLC: `docs/engineering/definition-of-ready.md`, `definition-of-done.md`, `issue-workflow.md`; `docs/templates/implementation-handoff.md`, `review-report.md`; `.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md`

## Getting started

The repository bootstrap follows the [bootstrap order](docs/engineering/bootstrap-plan.md). So far the pnpm workspace has `apps/api` (NestJS), `apps/web` (Next.js App Router), `packages/database` (Prisma) and `packages/testing` (Testcontainers), plus a development Compose file, the REST contract pipeline (Zod → OpenAPI → generated client), single-operator auth, the three architecture gates and PR CI ([Continuous integration](#continuous-integration)), and the first business slice: create and list projects ([Projects](#projects)). Add their setup commands here when they land. **Do not invent commands that do not yet exist.**

### Prerequisites

- Node.js 24 LTS (`engines.node` is `>=24.0.0 <25`; pnpm refuses other versions because `engineStrict` is on).
- pnpm 11, exactly the version in `packageManager` (`pnpm@11.22.0`). With Corepack: `corepack enable`.
- Docker with Compose v2, for the local PostgreSQL and Redis and for the Testcontainers integration tests.

### Install

```bash
pnpm install --frozen-lockfile
```

### Configure the environment

```bash
cp .env.example .env
```

`.env` is git-ignored; never commit it. `.env.example` holds dev-only placeholders, not credentials. Docker Compose, Prisma (`packages/database/prisma.config.ts`) and the API (`pnpm dev`, `pnpm --filter @agentic-studio/api start`) read the repository-root `.env`; variables already set in the shell take precedence.

| Variable | Used by | Notes |
| --- | --- | --- |
| `COMPOSE_PROJECT_NAME`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | `compose.yaml` | Local database only. |
| `POSTGRES_PORT`, `REDIS_PORT` | `compose.yaml` | Host ports, bound to `127.0.0.1` only. Change them if 5432/6379 are taken. |
| `DATABASE_URL` | API, Prisma | Required. Must match the Compose values. |
| `API_PORT` | API | Default `3001`. Replaces the former `PORT`, which `next dev` also reads. |
| `API_HOST` | API | Bind address. Default `127.0.0.1` (localhost only); a deployment sets it explicitly. |
| `REDIS_URL` | API | Required. Sessions and login-failure counters. Must match the Compose Redis port. |
| `STUDIO_ORIGIN` | API | Default `http://localhost:3000`: the web app's origin, the only origin accepted on mutations. Plain HTTP only for localhost; https makes the session cookie `Secure` (`__Host-studio_session`). |
| `API_TRUSTED_PROXIES` | API | Default empty. Comma-separated IPs/CIDRs whose `X-Forwarded-For` is trusted for the client IP (rate limit). A proxied deployment must list its proxy addresses here (see [Web `/api` proxy](#web-api-proxy)); the server Compose stack sets it to its reverse proxy ([Deployment](docs/engineering/deployment.md#reverse-proxy-and-tls)). |
| `STUDIO_OPERATOR_PASSWORD_HASH` | API | Required. Argon2id hash of the operator password (see [Operator login](#operator-login)), in single quotes in `.env`. Never the plaintext. |
| `STUDIO_SECRETS_KEY` | API | Required. Master key for secrets stored in PostgreSQL: 32 random bytes, base64. See [Secrets key](#secrets-key). |
| `STUDIO_DATA_DIR` | API | Required on every platform. Absolute path of an existing, writable directory **outside the repository checkout** (e.g. `/home/you/.local/share/agentic-studio`) where Studio keeps repository data such as Clones. Outside Windows it may contain only letters, digits and `._/-` (no spaces): the SSH key path under it is passed to `ssh` on a command line. See [Repository features (Linux only)](#repository-features-linux-only). |
| `STUDIO_SSH_KNOWN_HOSTS` | API | Optional, default empty. Git hosts trusted over SSH without asking, as known_hosts lines. See [Trusted SSH hosts](#trusted-ssh-hosts). |
| `STUDIO_GIT_ALLOW_PRIVATE_REMOTES` | API | Default `false`. `true` lets Studio connect to Git remotes on loopback and private addresses (`127.0.0.0/8`, `::1`, `10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`, `fec0::/10`), e.g. a self-hosted Git server on your LAN. Link-local and cloud metadata addresses are refused regardless. See [Remote address policy](#remote-address-policy). |
| `STUDIO_GIT_ALLOW_FILE_REMOTES` | API | Test-only. `true` lets the Git adapter use local `file://` fixture remotes. Accepted only with `NODE_ENV=test`; any other environment refuses to start. |
| `STUDIO_WORKER_TOKEN` | API | Optional. The token the agent worker sends on the worker routes (`/api/worker/`): at least 32 characters, e.g. `openssl rand -base64 32`; copy the same value into the agent worker's own `apps/agent-worker/.env`. Unset or empty: every worker route rejects. Never logged; only its SHA-256 digest is kept in memory. |
| `STUDIO_CONTROLLER_TOKEN` | API | Optional. The token the environment controller sends on the controller routes (`/api/controller/`): at least 32 characters, e.g. `openssl rand -base64 32`, and never equal to `STUDIO_WORKER_TOKEN` (the API refuses to start otherwise). Unset or empty: every controller route answers 401. Accepted on the controller routes only; the worker token and sessions are refused there. Never logged; only its SHA-256 digest is kept in memory. |
| `STUDIO_CONTROLLER_LEASE_SECONDS` | API | Default `60` (10-3600). Seconds a claimed Preview operation may go without a controller report before it fails as `controller_lost`. |
| `STUDIO_PREVIEW_MEMORY_MB`, `STUDIO_PREVIEW_CPU_PERCENT`, `STUDIO_PREVIEW_TASKS_MAX`, `STUDIO_PREVIEW_BUILD_MINUTES` | API | Defaults `1024` MiB (128-65536), `100` % (10-6400), `512` tasks (64-32768) and `20` minutes (1-120). Copied onto each Preview build when it is requested. |
| `STUDIO_PREVIEW_MAX_RUNNING` | API | Default `3` (1-50): the most Previews that run at the same time. A Project takes a place while its Preview runs or a build of it is requested or claimed. |
| `STUDIO_PREVIEW_LOG_MAX_BYTES` | API | Default `2097152` (64 KiB-1 GiB). Cap on a Preview operation's stored log; at the cap one notice line is stored and later lines are dropped. |
| Agent worker settings | agent worker | Not in this file. The worker has its own `apps/agent-worker/.env` (from `apps/agent-worker/.env.example`): `STUDIO_API_URL`, `STUDIO_WORKER_TOKEN` (the same value as the API's), `STUDIO_WORKER_POLL_MS`, `STUDIO_WORKER_HEARTBEAT_MS`, optional `STUDIO_WORKER_REQUEST_TIMEOUT_MS` (default 30000). Also `CLAUDE_CODE_ENABLED`, `CODEX_CLI_ENABLED`, `CLAUDE_CODE_BIN`, `CODEX_CLI_BIN`, `STUDIO_WORKER_RUNNER` and `STUDIO_WORKER_ENVIRONMENT`: see [Provider switches (agent worker)](#provider-switches-agent-worker); only a `development` or `test` environment also accepts a Run whose remote is a local path. For Working copies (Issue #98): `STUDIO_WORKER_DATA_DIR` (absolute: per-project caches and each Run's directory), `STUDIO_AGENT_GIT_NAME` and `STUDIO_AGENT_GIT_EMAIL` (the Agent account's commit identity), optional `STUDIO_WORKER_MIN_FREE_GB` (default 10, Issue #143): below this much free disk no new Run is prepared. How long Working copies are kept is Studio's setting (`STUDIO_RETENTION_*` in the API's environment, see [Working copy retention and disk](docs/engineering/deployment.md#working-copy-retention-and-disk)); the worker's former `STUDIO_WORKER_RETENTION_*` settings are gone. Optional `STUDIO_WORKER_KILL_GRACE_SECONDS` (default 10, Issue #100): how long a stopped Run step's processes get after the interrupt before they are killed. After a crash, the next start stops a Run step's leftover process groups only while their recorded leader is still alive (same boot, same start time, the agent user's): children of a leader that died are left running (the safe side against reused pids), while the Run's containers are still removed. Git credentials for fetching come from the agent user's own Git configuration, and the worker writes none. It never reads the root `.env`, runs on Linux only, and refuses to start if `DATABASE_URL`, `REDIS_URL`, `STUDIO_SECRETS_KEY`, `STUDIO_OPERATOR_PASSWORD_HASH` or `POSTGRES_PASSWORD` is in its environment. |
| `STUDIO_WORKER_LEASE_SECONDS` | API | Default `60` (10–3600). A Run claimed by an agent worker that sends no heartbeat for this long fails with `worker_lost`. |
| `STUDIO_RUN_STEP_MINUTES` | API | Default `60` (1–1440). The longest a Run step may work; the agent worker stops it there and the Run ends as `timed_out`. Copied onto each Run when it starts. |
| `STUDIO_RUN_MAX_STEPS` | API | Default `10` (1–100). The most Run steps a Run may take; one more ends it as `failed` (`step_limit`). Time waiting for the operator does not count. |
| `STUDIO_RUN_WAITING_DAYS` | API | Default `14` (1–365). A Run waiting for the operator longer than this is cancelled by Studio, with that as the reason. |
| `STUDIO_RUN_LOG_MAX_BYTES` | API | Default `8388608` (8 MiB; 65536–1073741824). Cap on a Run's stored log, in bytes of event text. When it is reached, one "log truncated" entry is stored, later output is dropped and the Run continues. |
| `API_ORIGIN` | web (`/api` rewrite), validated by the API | An http(s) origin; target of the rewrite. See [Web `/api` proxy](#web-api-proxy). |
| `STUDIO_WEB_API_PROXY` | web (`next build`, `next start`) | Default unset (off). `true` opts a production build into the `/api` rewrite. See [Web `/api` proxy](#web-api-proxy). |

The API validates its environment with Zod at start-up (`apps/api/src/platform/config`) and exits with a list of the invalid variable names (never their values) instead of starting half-configured.

### Provider switches (agent worker)

The agent worker starts a provider's CLI only when that provider's switch in its own `apps/agent-worker/.env` is on ([Security](docs/engineering/security.md) §2):

| Variable | Default | Meaning |
| --- | --- | --- |
| `CLAUDE_CODE_ENABLED` | off | Claude Code. Only the exact value `true` turns it on; missing, empty, `false`, `1`, `yes`, `TRUE` or anything else is off. |
| `CODEX_CLI_ENABLED` | off | Codex CLI, by the same rule. Each provider has its own switch: one never turns on the other. |
| `STUDIO_WORKER_RUNNER` | `cli` | `cli` starts the provider's official CLI; `fake` uses the scripted fake runner (no CLI, no network). |
| `STUDIO_WORKER_ENVIRONMENT` | `production` | `production`, `development` or `test`. The worker refuses to start with `STUDIO_WORKER_RUNNER=fake` in `production`. |
| `CLAUDE_CODE_BIN`, `CODEX_CLI_BIN` | `claude`, `codex` | The CLI binary started for each provider: a command name on `PATH` or an absolute path. The worker starts only the binary of the Run's provider, and only through its single spawn boundary. |
| `STUDIO_CODEX_SANDBOX` | `workspace-write` | The Codex sandbox mode, set from the rootless Docker trial (ADR 0002). `workspace-write` is the only accepted value; the worker refuses to start with any other. |

- **Both switches default to off.** Turning one on is a separate operator action, taken only after the provider's compliance record under `docs/engineering/provider-compliance/` is `Approved` and still applicable; setting the switch is not itself a compliance or terms approval. When an approval no longer applies, the operator turns the switch off before any further Run.
- The switches live only in the worker's configuration: not in the database, not settable through the API, and nothing in a Run (Task, agent definition, repository content, tool or MCP output, model output) changes them. The worker reads them once at start; restart it after a change.
- A Run for a switched-off provider fails with `provider_disabled`. The worker checks the switch before every Run step, in both runner modes, and again at the single place that starts a CLI process.
- The worker reports its runner mode and switches to Studio before every claim and with every heartbeat. `GET /api/providers` and the New run dialog show a switched-off provider, or every provider when no worker has reported within `STUDIO_WORKER_LEASE_SECONDS`, as unavailable with the reason, and Studio refuses to start such a Run (409). The worker's own check stays authoritative.
- In `cli` mode a switched-on provider runs with its official CLI: Claude Code (#105) and Codex (#106). At start the worker checks each switched-on CLI (Codex: a complete install from the official standalone installer and a supported version) and reports a provider it cannot run as unavailable, with the reason. Development and tests use `STUDIO_WORKER_RUNNER=fake` with `STUDIO_WORKER_ENVIRONMENT=development` or `test`.
- **Codex** runs in its `workspace-write` sandbox with network access on (`STUDIO_CODEX_SANDBOX`, ADR 0002); every Codex Run step states the mode in the Run's log. Studio owns the agent user's Codex configuration (`~/.codex/config.toml`, `rules/`) and rewrites it before every step, marking each Working copy untrusted, so a repository's `.codex/` configuration, hooks and rules are not loaded; the worker puts the text of its `AGENTS.md` into the prompt itself (the CLI skips it for an untrusted project), as it does for Claude Code. Studio's guardrails for Codex are its command rules; there is no Studio hook, and a user-level `~/.codex/hooks.json` is removed before every step. Known limitation: a repository's skills are still offered to Codex (no documented setting disables them). The agent cannot commit in the sandbox; the worker commits and delivers its changes.
- **Accepted risks of Codex with the ChatGPT plan login** ([compliance record](docs/engineering/provider-compliance/2026-11-14-codex-cli.md), accepted by the operator on 2026-11-15): Studio may run **two Codex Runs at the same time on one login**, which the provider's CI/CD guidance advises against, and Codex Runs may work on the operator's **public repositories**, although the provider's non-interactive guidance says not to use this workflow for public or open-source repositories. The Run page of a Codex Run states both.

### Repository features (Linux only)

Connected Repositories (Epic #55) run the system `git` binary and an SSH client under the hardening baseline of [Security](docs/engineering/security.md) §4. They work on **Linux only** (containers, CI, a VPS). On Linux the API checks at start-up that `git` 2.38.0 or later is installed and refuses to start otherwise. On other platforms, including native Windows, the API starts and everything else works; Git operations report an unsupported platform. `STUDIO_DATA_DIR` is required everywhere, so the configuration is the same on every platform.

### Remote address policy

Studio connects only to Git remotes on public addresses unless told otherwise (Issue #69; [Security](docs/engineering/security.md) §4). Before Git or ssh starts, the remote's host is resolved and **every** address it resolves to is checked; Git and ssh then connect only to a checked address, so a second DNS answer cannot redirect them. HTTP redirects are never followed: connect with the repository's final URL.

- **Always refused:** link-local addresses (`169.254.0.0/16`, `fe80::/10`, including the cloud metadata service `169.254.169.254`), other known metadata addresses (`100.100.100.200`, `192.0.0.192`, `168.63.129.16`, `fd00:ec2::254`, `fd20:ce::254`), `0.0.0.0/8`, `::`, multicast and reserved ranges.
- **Only with `STUDIO_GIT_ALLOW_PRIVATE_REMOTES=true`:** loopback and private ranges, for a self-hosted Git server on your LAN.

An IP-literal URL (also in numeric forms such as `0x7f.1` or `2130706433`) that the policy refuses is a field error at Connect; a host name that resolves to a refused address fails the clone with the reason `remote_not_allowed`.

### Trusted SSH hosts

A private repository is connected over SSH (`git@host:owner/repo.git` or `ssh://…`) with a Deploy key Studio generates for the project (Story #62): Studio shows the public key, you add it on the Git host as a read-only deploy key, then choose **Verify and clone**. Before it trusts a Git host, Studio checks the host's key:

- Hosts listed in `STUDIO_SSH_KNOWN_HOSTS` are trusted without asking. The value holds standard known_hosts lines (`<host>[,<host>] <key type> <base64 key>`; `[host]:port` for a port other than 22). Hashed host names, wildcards and `@cert-authority`/`@revoked` markers are not supported.
- Any other host (also github.com when it is not listed): Studio retrieves its key and shows its SHA256 fingerprint; compare it with the one the provider publishes and confirm. The key is then pinned for that repository.
- A host that later presents another key fails with `host_key_mismatch` and is never accepted automatically. If a provider rotated its key, update `STUDIO_SSH_KNOWN_HOSTS`, or disconnect and connect the repository again.

Copy the lines from the provider's official page, never from a scan of the network you are on: [GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints) (also the `ssh_keys` of `https://api.github.com/meta`), [GitLab.com](https://docs.gitlab.com/user/gitlab_com/#ssh-known_hosts-entries), [Bitbucket Cloud](https://support.atlassian.com/bitbucket-cloud/docs/configure-ssh-and-two-step-verification/). No host key is committed to this repository. Two ways to write several lines:

```sh
# .env: one line per entry, inside double quotes (Node's --env-file reads multi-line values)
STUDIO_SSH_KNOWN_HOSTS="github.com ssh-ed25519 <key from the provider's page>
gitlab.com ssh-ed25519 <key from the provider's page>"

# an environment variable set on one line: separate the entries with a literal \n
STUDIO_SSH_KNOWN_HOSTS='github.com ssh-ed25519 <key>\ngitlab.com ssh-ed25519 <key>'
```

Blank lines and `#` comments are ignored. The API refuses to start on a malformed line and names its line number, never its content. Retrieving a host key needs `ssh-keyscan` (part of the OpenSSH client, like `ssh`).

### Operator login

The Studio has one operator, who signs in with a password. The API stores only an Argon2id hash of it. Generate the hash locally:

```bash
pnpm --filter @agentic-studio/api run auth:hash-password   # type the password twice (hidden); prints the hash
```

Put the printed hash in `.env` as `STUDIO_OPERATOR_PASSWORD_HASH='$argon2id$...'` (single quotes). The API refuses to start without a valid Argon2id hash at the OWASP baseline or stronger. Then open http://localhost:3000/login.

- `POST /api/auth/login` `{ "password": "..." }` sets an HttpOnly session cookie. `GET /api/auth/session` reports the session. `POST /api/auth/logout` ends it.
- Every API route needs a session (401 problem+json without one) unless it is explicitly public: health and login.
- Mutations need `Origin: <STUDIO_ORIGIN>` (or `Sec-Fetch-Site: same-origin`) and a JSON body. A browser on the Studio origin does this by itself; with curl, add `-H "Origin: http://localhost:3000" -H "Content-Type: application/json"`.
- After 5 failed logins from one IP (IPv6: one /64) in 15 minutes, or 50 overall in an hour, login answers 429 with `Retry-After`. In local development all browser requests come through the `next dev` rewrite, so they share one IP. Locked out locally? `docker compose exec redis redis-cli DEL auth:login-failures:global` clears the global counter (see the recovery procedure in `security.md` §8).
- A session ends after 12 hours of inactivity, and in any case 30 days after login.

Cookie, session lifetime, Origin, rate-limit and proxy rules are canonical in [`security.md` §8](docs/engineering/security.md).

### Secrets key

Secrets the Studio holds (such as a project's deploy key) are encrypted in PostgreSQL with AES-256-GCM under a master key from `STUDIO_SECRETS_KEY` ([ADR 0001](docs/architecture/adr/0001-secret-store.md)). Generate 32 random bytes, base64-encoded, with either command:

```bash
openssl rand -base64 32
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Put the output in `.env` as `STUDIO_SECRETS_KEY=...`. The API refuses to start when the key is missing, is not standard base64 or does not decode to exactly 32 bytes; the message names the variable, never its value.

- **Keep the key safe and separate from the database backups.** It never enters the database, Git or logs; never commit it or reuse a key from an example.
- **Losing the key makes every stored secret unrecoverable.** There is no recovery path. Once repository connections exist (Epic #55), the affected repositories will have to be disconnected and connected again, with new deploy keys registered on the Git host.
- **A database backup is useless for secrets without the key.** Restoring a backup restores the encrypted secrets only; back the key up separately, in a password manager or secret vault.
- Key rotation is not supported yet: changing the key makes the existing secrets unreadable, just like losing it.

### Projects

After signing in, the Studio home links to http://localhost:3000/projects, where the operator creates projects and sees them newest first. API (session required; `POST` also needs the Origin and JSON rules above):

- `POST /api/projects` `{ "name": "..." }`: the name is trimmed and internal whitespace runs collapse to one space (case kept); it must then be 1–100 characters. 201 `{ id, name, createdAt }`; 400 problem+json with a field error on `name`; 409 problem+json (field error on `name`) when another project has the same name ignoring case, enforced by a unique index on the lower-cased name.
- `GET /api/projects`: 200 `{ items: [...] }`, newest first (`createdAt`, then `id`); `items` is empty when there are no projects.

Code: `apps/api/src/modules/projects` (features `create-project` and `list-projects`, domain entity, value object and repository port, Prisma repository) and `apps/web/src/modules/projects` (create form and list), composed by `apps/web/src/app/(studio)/projects/page.tsx`.

### Start PostgreSQL and Redis

```bash
docker compose up -d     # PostgreSQL 18 and Redis 8 on 127.0.0.1
docker compose down      # stop; add -v to also delete the local data volumes
```

### Database migrations

The Prisma schema and migration history live in `packages/database/prisma/`.

```bash
pnpm db:migrate:deploy   # apply committed migrations (the same command CI and deployments use)
pnpm db:migrate:dev      # create a new migration from schema changes during development
```

The first committed migration is an intentionally empty baseline; business tables arrive with the slices that own them (`projects` is the first, Story #16). There is no `db push` or reset flow: migrations are reviewed, versioned code.

> **Warning: decline any reset.** When `prisma migrate dev` detects drift between the migration history and your local database, it offers to **reset the database, deleting all its data**. Answer no. To review the SQL before anything is applied, create the migration only: `pnpm db:migrate:dev --create-only`, read and commit `packages/database/prisma/migrations/<timestamp>_<name>/migration.sql`, then apply it with `pnpm db:migrate:deploy`.

### Run locally

```bash
pnpm dev
```

This first builds the workspace packages (`packages/*`, including `prisma generate`), then starts both apps in parallel:

| App | URL | Notes |
| --- | --- | --- |
| `apps/web` | http://localhost:3000 | Studio home with a link to the Projects page (http://localhost:3000/projects); without a session the browser is sent to `/login`. In `next dev`, `/api/*` is rewritten to the API, so the browser only talks to one origin (no CORS). |
| `apps/api` | http://localhost:3001/api | NestJS with the global `/api` prefix. `API_PORT` overrides the port. |

Check the API through the web origin:

```bash
curl -i http://localhost:3000/api/health         # 200 {"status":"ok"} (public); 503 problem+json if Redis is unreachable
curl -i http://localhost:3000/api/auth/session   # 401 problem+json until you sign in
```

If you run the API on another port or host, set `API_ORIGIN` for `apps/web` so the dev rewrite targets it (see below). Deployment routing is out of scope for now.

### Web `/api` proxy

The canonical rules for the web app's same-origin `/api/*` rewrite to the API (Issue #30 decision 3; implemented and unit-tested in `apps/web/next.config.ts`):

- **`next dev`** always rewrites, to `API_ORIGIN` or the default `http://localhost:3001`. `next dev` does not read the root `.env`; set `API_ORIGIN` in the shell when the API runs elsewhere.
- **Production (`next build`, `next start`)** rewrites only on the explicit opt-in `STUDIO_WEB_API_PROXY=true`, which then requires `API_ORIGIN`. `API_ORIGIN` alone does not enable it (the build logs a warning). `false` or unset means no rewrite.
- The rewrite is baked into the build: set both variables at build time, and the same values at start (the config is evaluated again). `pnpm e2e:smoke` does this.
- Any other flag value, `true` without `API_ORIGIN`, or an `API_ORIGIN` that is not a bare http(s) origin fails the build or start. The error names the variable, never its value.
- Behind this rewrite or any other proxy, list the proxy in the API's `API_TRUSTED_PROXIES`, or all clients share one login rate-limit bucket ([Security](docs/engineering/security.md) §8).
- **Live Run logs are server-sent events** (`GET /api/runs/:runId/events/stream`, Issue #99). No proxy in front of the API may buffer or compress them, or new log lines arrive late or only at the end. The API sends `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no` (which some reverse proxies honour) and a `: keep-alive` comment every 15 seconds, so an idle stream is not timed out by a proxy with a read timeout above that. For any other reverse proxy, turn response buffering off for this path. `pnpm e2e:smoke` proves that the web `/api` rewrite streams the log live. A stream closes when its operator session ends (checked on each keep-alive), and at most 5 streams per session and 50 in total are open (429 beyond).

### Checks

```bash
pnpm check:api   # Prettier check, then ESLint, typecheck and build of apps/api and the packages it uses
pnpm check:web   # Prettier check, ESLint, TypeScript typecheck, production build of apps/web
pnpm test:api    # Vitest unit and integration tests of apps/api and the packages it uses (needs Docker)
pnpm test:web    # Vitest + React Testing Library tests of apps/web (jsdom)
pnpm architecture:api        # Architecture gate for apps/api
pnpm architecture:web        # Architecture gate for apps/web
pnpm architecture:monorepo   # Architecture gate for the apps/packages workspace graph
pnpm e2e:smoke   # Playwright smoke test against built apps, PostgreSQL and Redis (needs Docker; see below)
pnpm format      # Write Prettier formatting for the workspace
```

`pnpm test:api` builds `packages/*`, then runs Vitest in `apps/api` and `packages/testing`. Integration tests start throwaway PostgreSQL/Redis containers through `@agentic-studio/testing` (Testcontainers), so they need a running Docker daemon but neither Compose nor `.env`. Test conventions:

- Tests live next to the code in `__tests__/` folders and end in `.test.ts`; tests that need containers end in `.integration.test.ts`.
- HTTP tests build the app with `createApp(config)` from `apps/api/src/app.ts` (the same set-up as `main.ts`) and call it with Supertest. `testConfig()` in `apps/api/src/__tests__/test-config.ts` gives a complete config with placeholder values; tests that log in hash their own throwaway password. Auth tests (`platform/auth`) use a real Redis from `startRedis()`.
- Persistence tests use a real PostgreSQL from `startPostgres()` and apply the committed migrations with `deployMigrations()` from `@agentic-studio/database/migrations`; never a mocked ORM.
- HTTP tests of a business module through the whole app (PostgreSQL + Redis + login) use `startStudioServices()`, `startStudioApp()` and `signIn()` from `apps/api/src/__tests__/studio-test-app.ts` and live in `apps/api/src/__tests__/`: building the app reaches the database client, which `architecture:api` forbids for anything under a feature folder, tests included. Handler unit tests stay next to the feature and use an in-memory adapter of the repository port.

`pnpm test:web` runs Vitest in `apps/web` with a jsdom environment and React Testing Library. It follows the API conventions above: tests live in `__tests__/` next to the code and end in `.test.ts` or `.test.tsx`, and Vitest globals are off (import `describe`/`it`/`expect` from `vitest`). Feature tests render the real components with the real generated client and TanStack Query and fake the API at `fetch` (`vi.stubGlobal`); `vitest.setup.ts` resolves the client's relative `/api` URLs against the jsdom page URL, as a browser does.

`pnpm e2e:smoke` (`tests/e2e/run-smoke.mjs`) runs the walking-skeleton smoke test, the same way locally and in CI: it builds the packages, the API and the web app, starts throwaway PostgreSQL and Redis containers (Testcontainers, so it needs Docker but neither Compose nor `.env`), applies the migrations, generates a random throwaway operator password for the run (only its hash reaches the API; nothing is stored), starts the API on `127.0.0.1:4501` and the web app on http://localhost:4500 (`E2E_API_PORT` / `E2E_WEB_PORT` override them), runs Playwright (`tests/e2e/smoke.spec.ts`: login → create project → list → reload) and always stops the servers and containers. Install the browser once with `pnpm exec playwright install chromium`. Playwright output goes to the git-ignored `tests/e2e/test-results/`.

### Architecture gates

The rules of [`quality.md` §4](docs/engineering/quality.md) are enforced by three separate gates. Each one type-checks the gate code, then runs its Vitest project in `tests/architecture/`:

| Gate | Checks | Rules |
| --- | --- | --- |
| `pnpm architecture:api` | `apps/api/src` | Business modules import each other only through `contracts/`; `platform/` and `shared/` reach modules only through `contracts/`; only the composition root `src/app.module.ts` imports a `{module}.module.ts` (nothing under `src/modules/` does); a module contains only `application/`, `domain/`, `entry-points/`, `infrastructure/`, `contracts/` and `<m>.module.ts`; `domain/` is free of NestJS, ORM, database, queue, HTTP, file-system/process and infrastructure code; `application/ports/` never import `infrastructure/`, `entry-points/`, the rest of `application/`, `platform/database/`, the ORM or concrete clients; a module's `contracts/` never import its own `domain/`, `application/`, `entry-points/` or `infrastructure/`, the ORM or concrete clients; features and entry points never import `infrastructure/`, the database client, Prisma or concrete queue/Redis/database/Docker/Git/process clients (including framework integrations and wrappers such as `@nestjs/bullmq`, `@nestjs/typeorm`, `@nestjs/microservices` or `pg-boss`, matched by pattern), directly or through any chain of re-exports (`reachable`), also through a workspace package (`@agentic-studio/*` resolves to its `src/`); Prisma only in `infrastructure/repositories/`; relative and `@agentic-studio/*` imports resolve, also inside the workspace packages the graph reaches (only `packages/database`'s import of its not-yet-generated Prisma client is exempt); no file or module cycles; a feature folder has a `handler.ts`; `application/` imports no HTTP, request-schema, OpenAPI, queue or scheduler library and no controller or parameter decorator; `entry-points/` import no `infrastructure/` file and from repository or port files only domain errors (one pinned exemption, removed by #166); `contracts/` holds only `index.ts` and `events/`; no `shared`, `common`, `utils` or `helpers` directory in a module except `entry-points/http/shared/`; `infrastructure/` files live in `repositories/` or `adapters/`; integration events are versioned and publisher-owned (`contracts/events/<event-name>-v<n>.ts` exporting only `<EventName>V<n>`/`<EventName>V<n>Schema`, a published event name declared nowhere else and exposed only under its own name by its publisher's `contracts/index.ts`, no deep imports of another module's `contracts/events/`, no `…Event` declarations elsewhere in `contracts/`, no event in two modules); `…Repository` contracts only in `domain/repositories/`, `…Reader`/`…ReadRepository` ports only in `application/ports/`, and every business-module contract an `infrastructure/` class implements only in one of those two. |
| `pnpm architecture:web` | `apps/web/src` | Modules and `app/` use another module only through its `index.ts`; modules never import `app/`; `platform/` never imports `modules/` or `app/` (modules and `app/` may import `platform/`, e.g. the API client); `shared/` imports none of `modules/`, `app/`, `platform/`; no server, ORM, privileged or Node-only server imports (`@agentic-studio/*` resolves to its `src/`); only `platform/api/` imports `platform/api/generated/`; relative, `@/` and `@agentic-studio/*` imports resolve; no file or module cycles (the generated API client is exempt only from the cycle rules, for cycles between its own files). |
| `pnpm architecture:monorepo` | `apps/*`, `packages/*` | No app-to-app imports (including `agent-worker` and `environment-controller` once they exist); packages never import apps; other code reaches a package only by its `@agentic-studio/*` name, never a relative path; web never imports server packages (every `packages/*` package must be classified as web-allowed or web-forbidden); every `@agentic-studio/*` import resolves; no file or package cycles; the agent worker's production code imports only its own files, `@agentic-studio/contracts`, `zod` and Node core modules (not `module`, `cluster`, `worker_threads`), and only its spawn boundary imports `child_process`; the same rules on `package.json` dependencies. |

Dependency rules use [Dependency Cruiser](https://github.com/sverweij/dependency-cruiser) (`tests/architecture/*/gate.ts`); folder rules are Vitest assertions, and the api naming rules (events, repository contracts, ports) parse the source with the TypeScript compiler API (`tests/architecture/api/source-rules.ts`). Each gate checks the whole graph of its real tree and then its fixtures in `tests/architecture/fixtures/<gate>/`: every fixture must produce exactly its expected PASS or FAIL rules, every rule needs at least one FAIL fixture, and every [`quality.md` §5](docs/engineering/quality.md) row has its fixture. A change to a rule therefore needs a matching fixture. Fixtures are not production code: they sit outside every app, so no app build, lint or typecheck includes them.

The gate code in `tests/architecture/` is type-checked by each gate and formatted by `pnpm format:check`, but not linted.

The other target scripts in [`quality.md` §8](docs/engineering/quality.md) (`test:contracts`, `check:affected`) are **not implemented yet**.

### REST contracts (Zod → OpenAPI → client)

Feature Zod schemas are the single source of truth for HTTP payloads:

```text
Zod schema + createZodDto (apps/api)
  → nestjs-zod + @nestjs/swagger → apps/api/openapi.json (OpenAPI 3.1, committed)
  → @hey-api/openapi-ts → apps/web/src/platform/api/generated/ (Fetch client, committed)
```

```bash
pnpm contracts:generate   # build the API, write openapi.json offline (no server, no database), regenerate the client
pnpm contracts:check      # regenerate, then fail if openapi.json or the generated client differs from the committed version
```

- Run `pnpm contracts:generate` after changing a request or response schema, and commit `apps/api/openapi.json` and `apps/web/src/platform/api/generated/` with the change. Never edit generated files by hand.
- The generator also emits Zod schemas of the payloads (`generated/zod.gen.ts`). Forms use them, through `platform/api/schemas` (never `platform/api` itself, which stays free of them so that no shell route loads them), as client-side hints only (e.g. `createProjectRequestHint`); the API applies the full rules and its 400/409 field errors are final.
- A deliberate 4xx about specific fields (e.g. 409 for a taken project name) throws `FieldProblemException` (`apps/api/src/platform/http/problem-details.ts`), so its problem details carry `errors[]` like a 400.
- The web app imports the client only from `apps/web/src/platform/api` (its public entry point), never from `generated/`.
- Request bodies are validated by the global `ZodValidationPipe`; responses declared with `@ZodResponse` are validated and stripped by the global `ZodSerializerInterceptor`.
- Every API error is RFC 9457 `application/problem+json` (`type`, `title`, `status`, `detail`, `correlationId`, optional `errors[]` of `{ path, message }`; `path` uses dot notation such as `tags.1` for React Hook Form `setError`). 5xx responses are generic; their cause is logged server-side under the `correlationId`. The `ProblemDetails` schema is the documented `default` response of every operation.
- `nestjs-zod@5.6.0` does not yet declare NestJS 12 peers. A scoped `peerDependencyRules` entry in `pnpm-workspace.yaml` allows it until upstream support lands (#19); the validation, OpenAPI and determinism tests guard the combination.

### Continuous integration

`.github/workflows/ci.yml` runs on every pull request to `dev` (opened, synchronized, reopened) and on every push to `dev`. A newer push to a PR cancels its superseded run. The workflow has a read-only token, uses no secrets, never uses `pull_request_target`, and pins every action by commit SHA.

| Check (job name) | Runs |
| --- | --- |
| `changes` | `node --test "scripts/ci/*.test.mjs"`, then classifies the changed files with `scripts/ci/ci-policy.mjs` |
| `quality:api` | `pnpm check:api` |
| `quality:web` | `pnpm check:web`, then `pnpm format:check` (the whole repository) |
| `architecture:api` / `architecture:web` / `architecture:monorepo` | `pnpm architecture:api` / `architecture:web` / `architecture:monorepo` |
| `test:api` | `pnpm test:api` (Testcontainers PostgreSQL and Redis on the runner's Docker) |
| `test:web` | `pnpm test:web` |
| `test:contracts` | `pnpm contracts:check` |
| `e2e:smoke` | `pnpm exec playwright install --with-deps chromium`, then `pnpm e2e:smoke` (throwaway PostgreSQL and Redis via Testcontainers, random per-run operator password) |
| `security` | `pnpm audit --audit-level high` over all dependencies |
| `deploy:server` | ShellCheck, the server Compose file test, and the setup script and boundary checks in containers and on the runner VM ([Deployment](docs/engineering/deployment.md) §8) |
| `ci:required` | Always runs; the aggregate the `dev` ruleset requires |

- Jobs run on `ubuntu-24.04` with Node.js 24 and the pnpm version from `packageManager`. Linux CI is authoritative: a check that passes only on Windows is a bug.
- **Docs-only PRs.** The workflow always triggers. A PR is docs-only when every changed file (both sides of a rename) is under `docs/`, `.claude/skills/` or is a root `*.md` file; then the code jobs (every job above except `changes` and `ci:required`, including `security`) are skipped. Skipping the audit is safe because dependency files (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`) are never docs-only, and the post-merge run on `dev` always audits. Any other file, including anything in `.github/`, configuration, scripts, tests or the lockfile, runs every job. Pushes to `dev` always run every job.
- **`ci:required`** passes only when `changes` succeeded and every code job succeeded, or, for a docs-only PR, every code job was skipped. A failed, cancelled or wrongly skipped job makes it red. A new job must be added to `CODE_JOBS` in `scripts/ci/ci-policy.mjs` as well as to the `ci:required` `needs`; an unknown job fails the check. A policy test reads `ci.yml` and fails when `ci:required` `needs` and `CODE_JOBS` differ, when any job escapes `ci:required`, or when a job's `name:` is not its `quality.md` §7 check name.
- **`security`.** Audit exceptions go only in `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml`, each with a reason and a review date (Epic #8 decision 5). Prefer a patched version (a scoped `overrides` entry with the GHSA IDs, a reason, a review date and a tracking Issue, as for `js-yaml` under `@hey-api/json-schema-ref-parser`) over an exception.
- Run the policy tests locally with `node --test "scripts/ci/*.test.mjs"`.

## Working agreement

- GitHub Issues are the operational backlog. A User Story is normally integrated through one PR to `dev`; independent Technical Tasks may have their own PRs.
- Work in isolated branches/worktrees. Never merge or deploy without the required approval.
- Done means: relevant DoD checks, independent review, required CI, and post-merge verification are all satisfied.
- Documentation is in English. The repository documents are the canonical coding rules; Notion records the architectural decision history.

## Architectural decision history

Consolidated from project discussions and Notion decision records. Newer approved decisions supersede historical examples in the parent page:

- [Architecture decision hub (Notion)](https://app.notion.com/p/3fad4d814eb0817a9ba8c264625b4faa)
- [Frontend architecture](https://app.notion.com/p/412d4d814eb0818596d2dff8e7b2a136)
- [Walking Skeleton & Vertical Slices](https://app.notion.com/p/412d4d814eb081bdbe62c0d76b1c2d4b)
- [Guardrails & testing](https://app.notion.com/p/413d4d814eb0819499faecf3fe7f4afe)
- [GitHub Issues & PR workflow](https://app.notion.com/p/413d4d814eb08175b243ca84f1191271)
