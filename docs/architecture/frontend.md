# Frontend Architecture — Next.js / Feature-First

**Status:** Modular Frontend and Clean Boundaries are the accepted direction. The library selection for shared client state is strongly recommended but not finally locked; confirm before adding dependencies.

## 1. Architecture

- **Next.js App Router + TypeScript + shadcn/ui**.
- **Modular Frontend + Feature-First + Clean Boundaries**, not a backend-style Clean Architecture with `domain/application/infrastructure/presentation` repeated in every UI module.
- One app, **not** microfrontends. Code is organized around features and user interactions, not app-wide technical folders.
- NestJS owns business use cases, persistence, permission validation and authorization. Next.js owns routing, presentation, editor interactions and API integration.

## 2. Target structure

```text
apps/web/src/
  app/
    (auth)/login/
    (studio)/
      layout.tsx
      projects/
      agents/
      skills/
      workflows/
      executions/
      mcp/
      settings/
  modules/
    projects/        # includes Git UI
    agents/          # includes agent + skill UI
    workflows/
    executions/
    environments/    # e.g. project Preview screens
    mcp/
  platform/
    api/             # typed HTTP client
    auth/
    realtime/        # SSE lifecycle
    query/           # TanStack Query infrastructure, if adopted
    theme/           # next-themes provider (Client Component island), see §9
  shared/
    ui/              # shadcn-generated primitives (Button, Dialog…), see §9
    components/      # Agent Studio compositions built on shared/ui (StatusPill…), see §9
    hooks/
    lib/
```

The routing hierarchy is **not** the module hierarchy: `/skills` belongs to `agents`, and `/projects/:id/preview` can present `environments` in a project context.

Operator login/logout/session UI lives in `platform/auth/` (public entrypoint `platform/auth/index.ts`) because auth is cross-cutting platform, not a business module.

### Feature example

```text
modules/agents/
  features/
    agent-list/
    agent-editor/
    skill-list/
  components/
  api/
  index.ts          # intentional public API
```

Feature-specific hooks, tests, UI elements and schema live near the feature. No forced empty folders, no store in every feature.

## 3. Clean Boundaries

- Other modules consume **public exports** from `modules/{module}/index.ts` or another explicit public entrypoint; private deep imports are forbidden.
- Dependency direction: `app → modules → platform/shared`; `platform → shared`; `shared` never depends on business modules.
- Feature-to-feature imports inside a module are controlled; truly shared UI moves to that module's `components/` only when useful.
- Never import another module's private store, hook, data repository, or editor internals.
- Frontend never imports server app implementation code, raw ORM entities, secret access, CLI controls or controller internals.
- **Client tooling:** NestJS emits OpenAPI 3.1 (`nestjs-zod`/`@nestjs/swagger`); `@hey-api/openapi-ts` generates the typed Fetch client into `apps/web/src/platform/api/generated/`. No handwritten copies of API DTOs.
- **Form hints:** forms validate with the generated Zod schemas as hints; the API stays authoritative. Zod counts string lengths in code points, like the API and PostgreSQL. A rule OpenAPI cannot express, such as the API's input normalization (project names: NFC, trim, whitespace collapse), may be mirrored in the feature as one small, commented function that only feeds the hint, and is never a second source of the rule.
- One configure-once wrapper around the generated client handles the `/api` base URL, session credentials (`credentials: 'include'` when needed), typed errors and request tracing. Generation and drift checks are Technical Tasks that must exist before Story 1.
- A Studio Shell may aggregate navigation, breadcrumbs, notifications and global run indicators without breaking module ownership.

## 4. State ownership policy

**One source of truth per piece of state**, not a single global store.

| Kind of state | Recommended owner | Examples |
| --- | --- | --- |
| API/server state | **TanStack Query** | Project lists, agents, saved workflow definitions, execution metadata |
| Shared client/editor draft state | **Zustand**, scoped to feature/editor instance | Editor selection, undo/redo, unsaved draft (graph nodes/edges only once a graph editor exists) |
| Simple one-component UI state | React `useState` / `useReducer` | Dropdown, local disclosure |
| Form values/errors | **React Hook Form + Zod** | Create Project, Agent config, MCP form |
| Shareable navigation state | Next.js URL/search params | Filters, pagination, deep links |
| Live status/logs | SSE + appropriate cache update or bounded local buffer | Job progress and log stream |

- **No second editable copy of API state in Zustand** unless it is an explicit unsaved draft.
- Do not mirror React Hook Form values into another store.
- Shared client state uses one consistent store convention; no ad hoc mix of Context, Redux and Zustand.
- Scope mutable editor stores to a client-side provider/editor instance to avoid cross-request leakage.
- **A command does not write its response into the cache.** A mutation on a Run invalidates the Run and the Run lists, and its success handler returns that promise, so the mutation stays pending until the Run has been read again from its read endpoint; the page keeps showing the current Run until then. The command's own answer holds only what the caller cannot know otherwise (the id of a started Run, the outcome of a cancel).

**Decision note:** the responsibility model is settled. TanStack Query + Zustand-first for shared client state + React Hook Form is the recommended baseline; confirm versions and final adoption when adding those dependencies.

## 5. Editors and drafts

- **A Workflow is edited as a file** in the existing editor (below), with validation, Draft and Publish, and shown with a **read-only diagram** of its Phases ([ADR 0007](adr/0007-workflows.md)). A **graph editor** (React Flow) waits until Workflows have branches or parallel Phases; if it comes, the backend keeps owning a stable workflow definition model independent of the React Flow presentation schema.
- **Monaco** for agent and skill definitions (the Skills view of the `agents` module lists skills with their validation state; the agent detail lists its skills and the skill detail the agents that name it, each a link to the other page with `?open=<name>` (a note shows when the agents list was cut); a "New skill" link opens the editor on its New skill step, which makes `skills/<name>/SKILL.md` in the Draft from a template that validates and opens it; the tree marks skill folders with their state and the same marks as for agents show while typing), with validation and explicit publish semantics. The editor is a view over the definitions Repository: a file tree and an editor over Studio's Clone, with the same validation while typing (Epic #298). Text files are edited; binary assets are uploaded or replaced. **Save** and **Publish** are two steps: Save keeps a draft in Studio and reaches no agent; Publish shows the difference, takes a commit message and makes one commit.
- Heavyweight editors load lazily, only on relevant routes.
- **Workflows view** (`modules/workflows`, route `/workflows`, a sidebar entry next to Agents; `?open=<name>` opens one, as for skills). It lists the Workflows at the last fetched commit with their state (valid, usable, or not, with every reason and the Provider reason), loaded lazily like the Skills view. A Workflow opens a read-only diagram built with no graph library: the ordered list of its phases and checkpoints is the picture and its text equivalent at once (a phase shows its kind and its agent, a link to that agent; a checkpoint is drawn apart), and the way back from a review to the nearest work before it is drawn with plain CSS next to the cards and written as a sentence ("Changes requested go back to <id>, at most N times"). It uses design tokens only. "Open in editor" opens `/agents/editor` on `workflows/<name>/WORKFLOW.md`; the editor tree already shows the whole Repository, and publishing a Workflow file stays refused until the editor Story. An agent's detail lists the Workflows that name it, each a link.
- **Runs with a Workflow** (`modules/executions`, `modules/projects`). The New run dialog has one chooser, `Agent or Workflow`, in two groups (Agents, Workflows); only usable Workflows are offered, the Workflow list is read per opening like the agents, and the start sends `agent` or `workflow`, never both. The project's default (`defaultAgent` or `defaultWorkflow`) is preselected, and the Project settings card chooses either. The Run page shows a **timeline** in place of a Phases card (`features/run-detail/run-timeline.tsx`, loaded lazily with `next/dynamic` only for a Workflow Run; its order and marks are pure code in `run-timeline-model.ts`): one entry per execution of a Phase in one round, in the order things happened (by the Run-wide `firstStep` of each round of `phases[].parts[].rounds`; a running entry with no stored step follows the stored ones, pending Phases come last in the Workflow's order, an entry stored before parts and rounds were recorded sorts by part, round and Phase position). A collapsed entry is one line, a native `<button aria-expanded>` inside an `h3`: the state icon with its word, the Phase and its kind, the round, a review's Verdict as a word, the agent, the Run steps, the duration and the Estimated cost (the duration is the sum of the entry's Run steps, with "so far" while one works, "at least" when some step has no time, "not recorded" when none has, and "waited 12m 0s for an answer" apart when the Run waited for the operator after a step that asked a Question; that wait is no step's time); opened, it shows the Provider and model, the Token usage, the entry's **Run steps** (see the Run steps bullet below), the report (plain text, shortened after six lines or 480 characters with a "Read all" button, `aria-expanded`) and the findings, whose file leads to the Changes tab as before. The report, Verdict and findings come from what the answer carries (the Phase's current round and its `rounds`); an entry of an earlier part, or beyond the six kept rounds, says "Report not kept" and keeps its figures; a Phase that has not started is a plain pending row with no figures. The running entry has `aria-current="step"` and a polite live region names it when it changes. Between entries: a send-back ("Sent back n of limit", after a review entry whose Verdict is changes requested and whose Phase has a later round in the same part, numbered in order within the part; an earlier part keeps no Verdict, so a later round of the Phase is enough there), a Checkpoint ("Waiting for you" while the Run waits, "Passed" with what the operator wrote as plain text once the Phase started, "Not reached (yet)") before the first entry of the Phase it precedes, and a Follow-up (number, its text, "Carried n open findings" when it carried the findings) before the first entry of its part. A review that did not pass opens its last entry by default, with the open findings, and says "Review not passed" in words on its collapsed line too. A Run that kept no Token usage has no part or round numbers, so older Runs show less: one entry per Phase in Phase order, with its Follow-ups listed after the last entry. The "Workflow total" stays with the card (the send-backs used are in the summary bar); each entry's cost uses the usage text of `modules/executions/components/phase-usage.tsx` (incomplete, "no price", "Tokens not recorded", and "No figures" for an entry that took no Run step, never zero); the Workflow is named in Details, and the Runs list names the Workflow of a Run. A Workflow refusal (`workflow_unknown`, `workflow_not_usable`) is shown with the server's reason and re-reads the lists. `modules/executions` reads the list through the shared client, not through `modules/workflows`.
- **Run steps in the timeline** (`modules/executions`, Story #386). The single-Run answer's `runSteps` give each Run step its Phase position, part, round, start, end and outcome; `components/run-steps-model.ts` (pure, shared by the timeline and the Log tab) matches them to an entry (Phase, part and round; by Phase alone for a Run that keeps no part or round numbers), so a step with no stored row has no Phase and belongs to no entry, and sums the entry's duration. An opened entry lists its Run steps in order: a disclosure button (`aria-expanded`) with the number, the duration (`4m 12s`, `40s so far` while working, "not recorded" when a time is missing) and the outcome in words with an icon (Done, Asked a Question, Usage limit, Failed, Timed out, Cancelled, Working, Waiting for a worker, Not recorded), and "Waited 12m 0s for an answer" under a step that asked. Opening a step shows its log inline (`run-step-log.tsx`, the shared `LogViewer` and the same row builder as the Log tab, so the same lines, redaction marks and limits). **One live source:** `RunLogSource` (`features/run-log/run-log-source.tsx`) holds the page's only read of the Run's log (stored pages, then the one stream) and the Log tab and the opened steps both read from it through `useRunLogSource`; there is never a second stream. A working step is cut from that live log by its number, so it follows live. A finished step is read once with `GET /api/runs/:runId/events?step=<n>` through a query that never refetches (`useRunStepLog`, paged at `RUN_EVENTS_PAGE_MAX`, pinned to the OpenAPI `limit` maximum by a test), so reopening it reads nothing more; until that read arrives it shows what the live log already has. A Follow-up reopens the Run: the source starts over by a changed `generation` (the Run's Follow-up count) without remounting the page. The seconds of a working step tick only while one works.
- **The Log tab by Run step** (`modules/executions`, Story #386). The Log tab stays and is grouped into one section per Run step: the first `step_started` marker of a step becomes the section's heading, `Run step 3 · build · round 2 · 2m 42s · Done` (the Phase and round are left out for a step with no stored row; a working step says "working"; a missing time says "not recorded"), built by `LogRowBuilder` from the headings `run-steps-model.ts` derives from `runSteps`; the end marker, a repeated marker after a resume, and the step's result are plain rows inside the section. While the Run works (`queued`, `preparing` or `running`) only the newest section is open and the others are one click away (`LogViewer`'s `collapsedByDefault`; what the operator opened or closed wins over it); a Run that waits or has ended has every section open. "Log below" in a Workflow Run's conversation card scrolls to the step's heading and opens its section. A Run started with an agent gets the same grouping (its own timeline is the next bullet but one).
- **The Run page as built** (`modules/executions`, Story #387). Top to bottom: the header; the **summary bar** (one line that wraps: where the Run is, its working time, the Run steps used out of `stepBudget`, the total Token usage, the Estimated cost and, for a Workflow Run, the send-backs used out of the limit; every figure says "incomplete", "no price", "not recorded" or "none yet" where the Run's figures do, and the working time is the sum of the Run steps' time, captioned "Run steps only, not the time since the start"); for a Workflow Run the **progress strip** (the Phases and Checkpoints in the Workflow's order, each with an icon and a word, the current one `aria-current="step"` and marked with the word "Current", an icon and a heavier border, also when nothing happened there yet; the send-back count on the review that sent work back counts the current part only, so a Follow-up starts again; a small component of its own, because the Workflows diagram is a vertical definition view with no Run state; it scrolls inside its own area, which the keyboard reaches, and choosing a node opens the latest timeline entry of that Phase or the Checkpoint's mark, moves focus to it and scrolls it into view); then **only what needs the operator**, open: the stale-answer notice, a Question, a Checkpoint waiting, a failure, a resume, a failed delivery with "Retry delivery", the pull request a cancel left open, the first-delivery safety reminder, the pull request with its merge; the **timeline** (a Workflow Run's, or a Run started with an agent's); the Follow-up form; the Task (and a Workflow Run's conversation) with the **Details**; the commits; the Log and Changes tabs. A Question form stays above the timeline and the Follow-up form below it, as before; each kind of Run loads only its own timeline chunk with `next/dynamic`, and the shell stays as small as it was. The Details load as a lazy chunk and are a native disclosure, collapsed by default (also on the first render, read from `useSyncExternalStore` with a collapsed server snapshot), and the choice is remembered in this browser (`localStorage` under `studio:run-details-open`, every access in `try/catch`, collapsed without it). A Workflow Run's Details name the Workflow and its commit and no single agent, Provider or model; a Run with an agent names them. The notes that were banners above the page (why a queued Run waits, how a stopped Run ended, how the result was delivered, the agent's reported checks) are in the Details, and the end state is in the summary bar. A test pins that each state that needs the operator shows its control outside the Details. A Run with an agent has the summary bar (working time, Run steps used out of `stepBudget`, total Token usage, Estimated cost; no send-backs) and no strip: it has one Phase, so there is nothing to choose between.
- **The timeline of a Run started with an agent** (`modules/executions`, Story #388; `features/run-detail/agent-run-timeline.tsx`, its order and marks pure code in `agent-run-timeline-model.ts`, the marks shared with the Workflow timeline in `timeline-parts.tsx`; loaded lazily and only for a Run with no Workflow). One **entry per Run step** from `runSteps`, oldest first, each a native `<button aria-expanded>` inside an `h3`: the number, the outcome as an icon and a word (Done, Asked a Question, Usage limit, Failed, Timed out, Cancelled, Working, Waiting for a worker, Not recorded: colour is never the only signal), the duration (`4m 12s`, `40s so far` while it works), its Estimated cost (the same words as everywhere: "No figures reported (incomplete)", "Tokens not recorded") and "waited 12m 0s for an answer" after a step that asked. Opened, an entry shows the step's Token usage and Estimated cost (`runSteps[].usage`), **the agent's report** when the step ended with one (the stored result of the step, read with the step results the page already reads, plain text, shortened after six lines or 480 characters with a "Read all" button) and **the step's log** (`run-step-log.tsx`: live from the page's one stream while the step works, read once with `step=` when it is finished). The newest entry is open, so a working step shows its log at once; a polite live region names the working step and it has `aria-current="step"`. **Marks between the entries**, from the conversation (`run.messages`) the answer already carries, all plain text with the time: a **Question** (the options offered, the recommended one marked) after the step that asked, its **Answer** before the next step; a **Follow-up** (number, text, what a prepared one came from, "Carried n open findings", "No note." and the merged commit of a Bring up to date) at the start of its part, with **the end of the part before it** ("The first part ended: Succeeded · the draft pull request was delivered", the failure reason and any note) just before; and **"Resumed after the usage limit"** (the operator's message and the step that went on) before the step that ran again. **Placement rule:** the conversation is placed by its own order against the steps, and by a clock only for a resume. The k-th Question follows the k-th step whose outcome is `question`; the count assumes that, when fewer steps asked than there are Questions, the missing steps are the oldest (a step with no stored row can be anywhere, and then the Questions are placed from the end). An Answer follows its Question. An Answer that no Question came before is a resume after the usage limit: it is placed before the first step that last started after it, by the worker's clock against the API's, skipping steps with no start time and never passing a step whose Question is still to come. So clock skew can move a resume, and through it the Run steps before it (never a Question or an Answer relative to its own step), at most up to the next step that asked. The end of part n and Follow-up n+1 follow the last step of part n. A step's part is its own `part`; without one it is the Run's current part when its number is above the steps taken before the current part (the Run counts them), else the part of the step before it, so a step with no stored row that ran right after a Follow-up sits after that Follow-up. A mark that finds no place goes last; none is dropped. The time of every item the old card timed is kept: the Task's time on the Task card, the result's `reportedAt` with the report, and the time on each mark that has one (Question, Answer, resume, part end, Follow-up of a Run with an agent). A step's wait for an answer is worked out once by the model, not per entry. A Run with no step and no mark has no timeline card, only the Task. **Where each part of the old conversation card went** (for a Run with an agent; a Workflow Run keeps the card): the Task is a card of its own beside the Details with its time (the Run's input, read once, and not an event of the timeline); a Question and an Answer are marks (the Question form stays above the timeline); each Run step divider with its "log below" link is the entry itself, with its log inside; the agent's result is the report, with its time, inside the entry of the step that ended with it; a Follow-up, a bring up to date (note, merged commit), the source of a prepared Follow-up and the findings it carried are the Follow-up mark; the part-end states (state, delivery, reason, note) are the part-end mark; the usage-limit resume, which the card showed as an Answer, is its own mark. The Run page's "Log below" link and `showStep` stay for the Workflow Run's card.
- **A Run waiting at a Checkpoint** (`modules/executions`, Story #351). When `waiting.reason` is `checkpoint` (a Run answer, a list item), the Run page shows a card in the operator's amber, headed "Your Workflow is waiting for you": the Checkpoint's text, what the Phase before it reported (the agent's own text, rendered as plain text, never markup; for a Checkpoint that comes first it says no Phase has run yet), a "See what changed" button that opens the Changes tab, "Continue" with an optional note for the next Phase (at most 4,000 characters, checked before sending; no note field when no Phase follows, and the card says Continue then ends the Workflow) and "Stop here", which asks in a confirmation dialog (it delivers what exists, once; to end without delivering, cancel). Both requests name the Checkpoint the page showed (`checkpoint`), so a repeated click cannot pass the next one; a 409 `not_at_checkpoint` shows the server's text and reads the Run again, and the answer (the Run) replaces the cached Run at once. The timeline draws each Checkpoint between its entries ("Waiting for you" while the Run waits at it, "Passed" once the Phase after it has started); the Runs list marks a Run waiting at one with "At Checkpoint <id>", which a Run waiting for an answer does not get. The card is keyboard-operable, uses design tokens only, and is checked with axe in both themes (unit and browser tests).
- **Monaco as built** (`monaco-editor` 0.57.0, pinned exactly). The editor view (`/agents/editor`, `agents/features/agent-editor/`) is read-only until the operator switches on Edit; an edit is kept in `sessionStorage` per path until it is saved to the Draft, never sent anywhere else. It sets `links: false`, takes the language from the file extension and its colours from the design tokens, marks problems the shared validation (`@agentic-studio/agent-definitions`) finds in the open agent or skill (a skill is judged as the API's skills list judges a folder, with the API's problems kept for the Markdown files the browser holds no text of, and an agent against the skills as the Draft leaves them; the problem list covers the set the API judges: touched skills, touched agents and, by name, the agents the Draft leaves alone that name a touched skill), says when the API could not judge the Draft (`judged: false`: Publish stays off with the reason), warns before the entry file of a skill is renamed or deleted which agents name it, judges the open workflow while it is typed (the shared validation, and its phases against the agents as the Draft leaves them) with the workflow's read-only diagram beside its entry file (the diagram of the workflows module, reached through its public entry point and kept inside the lazily loaded editor chunk; with a problem it shows the last valid state and says so), offers "New workflow" from an "implement, then review" template, warns before an agent's entry file is renamed or deleted which workflows name it, and shows the Draft's changes in Monaco's diff editor from the same chunk. Monaco and its workers are bundled with the app and loaded from its own origin only: `monaco-view.tsx` is the one file that imports it, reached through `next/dynamic` (`ssr: false`), so no other route's first-load JavaScript contains it. It imports only the editor core, the Markdown, YAML, shell, Python, JavaScript and TypeScript tokenizers and the JSON service (checks off), not `editor.main`. It needs no CSP change beyond `worker-src 'self'` where a CSP is set, never `unsafe-eval` or an external origin.
- Lifecycle: `Load saved version → edit isolated draft → validate → save → publish`.
- A background API refetch never overwrites an unsaved draft. New execution runs use an approved immutable configuration snapshot, not changing editor buffers.

## 6. Next.js Server/Client boundaries

- Server Components for page/layout composition and low-interaction rendering; interactive workflows/forms/editors are isolated Client Components.
- Never expose secrets or backend privileged implementations to Client Components; verify with static rules and production builds.
- No business rules in Server Actions and no second domain layer in the web app.
- Previewed user code renders on a separate, isolated origin without Studio session cookies/access.

## 7. Communication & resilience

- REST for CRUD/commands/queries, SSE for logs/progress. WebSocket is not the default MVP choice.
- Centralized typed generated API client with consistent errors, timeouts, and auth/session behavior; the backend remains the authorization source of truth.
- **Auth baseline:** a dedicated login page uses the `/api/auth/login`, `/session` and `/logout` endpoints; server-side rules are canonical in [Security](../engineering/security.md) §8. On the browser side: only an opaque HttpOnly session cookie (never localStorage/sessionStorage tokens), same origin as `/api`, and Preview never shares the Studio's admin cookie origin.
- SSE reconnects recover authoritative state from a REST query; an in-memory log stream is never the sole audit record.
- **Run log:** the Run page reads the stored log in pages (`GET /api/runs/:runId/events`), then follows `GET /api/runs/:runId/events/stream` from the last seq it has. `platform/realtime` owns the lifecycle (open, `live`, `reconnecting` with backoff, `ended` on the server's `end` event); a reconnect resumes after the last seq, so the server's store fills the gap and nothing repeats. The shared `LogViewer` windows its fixed 20px rows with `@tanstack/react-virtual`, so long logs do not freeze the page.
- **Polling:** server state that a background job moves is read again only while it can move and the tab is visible (TanStack Query pauses intervals in a hidden tab and refetches on focus). A Run or a list of Runs is read every few seconds while any Run is under way, more slowly while Runs only wait for the operator, and not at all once all are final. The Repository card is polled while the Repository is `connecting`, `fetching` or `disconnecting`, and stops on any other state and on the 404 that says a disconnect finished. A refetch on focus never changes what the operator is looking at: selections and drafts are keyed to the load they belong to.
- **Pull request card:** the Run page asks the agent worker to read the pull request once when it opens (the API takes at most one request a minute per Run) and on "Refresh"; the 202 answer replaces the cached Run, so the page polls it until the worker has reported. While a check is queued or running, the page reads the checks again on its own, never on top of a request under way. Loading Review comments and preparing failing checks work the same way: the command only records a request, and the page follows the Run or the loaded set.
- **Untrusted text:** the agent's text, the instructions copied onto a Run (`pre-wrap`, collapsed, never links), CI logs, Review comments, commit subjects and Git output are shown as plain text only, never as markup. A link is made only for an `https://github.com` page without credentials or port (a pull request, its Files changed page, a check's page); any other address stays text. Text built from Review comments or failing checks puts each part in a fence its own content cannot end, and the operator reads and edits all of it before it is sent.
- **Own cache entries across modules:** a module's queries are private to it, so the executions module reads the projects it needs (names for Runs) through its own cache entries; importing the projects module's query from there would make a cycle, because the projects module composes the Runs section.
- **Run log rows:** the rows of a log are built incrementally. The events array grows in place and a version number says it did, so a live batch appends only the new events' rows and earlier rows stay the same objects; the `LogViewer` lays out only those. New step results or messages, or a new events array, lay the rows out again.
- The UI shows failures clearly and handles partial/long-running execution states.

## 8. Frontend quality gates

- Vitest + React Testing Library: forms, components, feature interactions, hooks.
- Playwright: meaningful user journeys (especially critical UI→API→DB slices).
- Automated accessibility checks and keyboard/navigation basics for changed UI.
- `architecture:web`: public entrypoint imports, layer direction, no cycles or private cross-module stores, server/client boundaries, structural feature-first conventions, and the styling rules of §9 (no `design-system/` imports in `apps/*`, no colour literals, `style=` colours or Tailwind palette utilities).
- Format, ESLint/React hook rules, strict TypeScript, build and relevant tests pass before merge.

## 9. Styling and UI components

The visual source of truth is the Agent Studio design system in `design-system/` (see its `README.md`). The app uses **Tailwind v4** (PostCSS, `tw-animate-css`), **shadcn/ui**, `next/font/google` (Inter, JetBrains Mono; downloaded at build time and self-hosted, never fetched from Google by the browser) and `next-themes` (class on `<html>`, dark by default; the theme provider is a Client Component island, layouts stay Server Components, §6).

**Tokens only**

- Colour, radius, spacing and shadow come from the tokens of `apps/web/src/app/globals.css`, through Tailwind utilities (`bg-surface`, `text-text-muted`, `rounded-lg`, `shadow-xs`). No raw colours (hex, `rgb()`, `hsl()` or other colour functions), no arbitrary colour values (`bg-[#…]`) and no ad hoc palette.
- `style=` props never carry colours, literal or not (`var(--brand)` included): they must be inline object literals with layout values only. Use a `className` token utility instead.
- No Tailwind default palette, under any spelling: no palette utilities (`bg-zinc-900`, `text-red-500`, `border-white`, with any variant prefix or opacity), no palette variables (`bg-(--color-zinc-900)`, `var(--color-red-500)`), no `theme(colors.…)` and no named colours in arbitrary values or properties (`bg-[red]`, `[color:red]`). Colour utilities name a token, which may take an opacity modifier (`border-run-failed/30`). **One exception:** a background scrim, `bg-black/<n>` or `bg-white/<n>` (any variant, opacity required), in `src/shared/ui/**` only, for the overlays of the shadcn primitives, because the design system has no overlay token and `globals.css` stays a copy of it. Text, border and other colours get no exception.
- `architecture:web` enforces these rules: hex and colour-function literals in `.ts`/`.tsx`/CSS/Sass under `apps/web/src/**` outside `globals.css` (in scripts by context, so `PR #1234`, selectors and URL fragments are not colours), colour properties, colour values or unverifiable values in `style=`, and the palette in every script string (class names reach `className` through `cn()`, `cva()` and constants), in stylesheet `@apply` lists and, for palette variables and `theme()`, in stylesheet declarations. The heuristics are documented in `tests/architecture/web/styling-rules.ts`. Prettier (`prettier-plugin-tailwindcss`) sorts classes.

**Design system and `globals.css`**

- `design-system/` is a **reference, never imported**: no script, stylesheet, build config (`next.config.*`, `postcss.config.*`) or manifest (tsconfig/jsconfig paths, `package.json`, shadcn `components.json`) in `apps/*` points at it (enforced by `architecture:web`).
- The UI label is **Integration branch** ([Glossary](glossary.md)) where the design-system prototype says "Default branch".
- `apps/web/src/app/globals.css` is an **owned copy** of `design-system/code/globals.css`, imported once by the root layout and excluded from Prettier so it stays diffable. After a design-system re-export it is re-synced by manual diff, in a reviewed PR. `pnpm guards:check` (CI `quality:web`) enforces that the copy stays byte-identical.

**Where components live**

- `shared/ui/` holds **shadcn-generated primitives**; `shared/components/` holds **Agent Studio compositions** built on them (for example `StatusPill`, `EmptyState`). Neither contains feature business logic (§3).
- **New component rule:** when `design-system/components/<Name>/README.md` exists, it is the spec: the same props, variants and class recipes. The component is implemented in `shared/` in the PR of the story that first needs it, not ahead of time. A component missing from the design system is **flagged to the operator**, not invented silently.
- Modules never define their own primitives and never restyle shared ones; a missing variant is added to the shared component.
- shadcn components are added with the shadcn CLI **pinned to an exact version at least 7 days old** ([Security](../engineering/security.md) §3); the generated code is reviewed like hand-written code.

**Responsive rules**

- Minimum supported width **360px**. Breakpoints: **phone** < 768px, **tablet** 768–1279px, **desktop** ≥ 1280px.
- On phones:
  - the sidebar is an off-canvas sheet, and the theme toggle lives in the operator menu;
  - page padding is `space-4`, and header actions wrap under the title;
  - dialogs become bottom sheets with a scrollable body and sticky actions;
  - lists become stacked cards or scroll inside their own box; the page never scrolls sideways.
- No hover-only affordances: everything reachable on hover is also reachable by tap and keyboard.
- Controls are at least **44px** on coarse pointers, and inputs use at least a **16px** font on phones (no zoom on focus).
- The app extends the design system to phones. Where they differ, **these rules win** until the design system is re-exported with phone layouts.

See [Quality](../engineering/quality.md) and [Security](../engineering/security.md).

Decision provenance: [Frontend architecture on Notion](https://app.notion.com/p/412d4d814eb0818596d2dff8e7b2a136).
