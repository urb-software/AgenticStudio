import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectRuns } from '..';
import { fakeRunsApi, problem, PROJECT } from './fake-runs-api';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const GITHUB = 'https://github.com/acme/shop.git';

function renderRuns() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProjectRuns projectId={PROJECT.id} repository="ready" />
    </QueryClientProvider>,
  );
}

const section = () => screen.getByRole('region', { name: 'Runs' });
const dialog = () => screen.getByRole('dialog', { name: 'New run' });
const taskInput = () => within(dialog()).getByLabelText<HTMLTextAreaElement>('Task');
const fromIssue = () => within(dialog()).getByRole('button', { name: 'From an Issue' });
const startButton = () => within(dialog()).getByRole('button', { name: 'Start run' });
const chooser = () => within(dialog()).getByRole('group', { name: 'Choose an Issue' });

const SUMMARIES = [
  { number: 12, title: 'Fix the login', labels: ['bug', 'p1'], updatedAt: '2026-12-01T10:00:00Z' },
  { number: 9, title: 'Add <b>pagination</b>', labels: [], updatedAt: '2026-11-30T10:00:00Z' },
];
const ISSUE = {
  number: 12,
  title: 'Fix the login',
  body: 'It breaks on **Safari**.',
  bodyCut: false,
  url: 'https://github.com/acme/shop/issues/12',
  comments: [],
  commentsCut: false,
};

async function openDialog(url: string | null = GITHUB) {
  const api = fakeRunsApi([]);
  api.setRepositoryUrl(url);
  renderRuns();
  await userEvent.click(within(section()).getByRole('button', { name: 'New run' }));
  await vi.waitFor(() => expect(within(dialog()).queryByText('Checking the agents…')).toBeNull());
  return api;
}

/** Opens the chooser with the Issues listed. */
async function openChooser(api: Awaited<ReturnType<typeof openDialog>>) {
  api.respondNext('issues', 200, { state: 'ready', issues: SUMMARIES });
  await userEvent.click(fromIssue());
  await within(chooser()).findByRole('list', { name: 'Open Issues' });
}

afterEach(() => {
  act(() => focusManager.setFocused(undefined));
  vi.useRealTimers();
  push.mockReset();
});

describe('New run dialog: from an Issue', () => {
  it.each([
    GITHUB,
    'https://github.com/acme/shop',
    'git@github.com:acme/shop.git',
    'ssh://git@github.com/acme/shop.git',
  ])('offers the choice for the GitHub repository %s', async (url) => {
    await openDialog(url);

    expect(await within(dialog()).findByRole('button', { name: 'From an Issue' })).toBeTruthy();
  });

  it.each([
    ['another Git host', 'https://gitlab.com/acme/shop.git'],
    ['a look-alike host', 'https://github.com.evil.test/acme/shop.git'],
    ['a local path', 'file:///srv/git/acme/shop.git'],
    ['no repository', null],
  ])('offers no choice for %s', async (_name, url) => {
    const api = await openDialog(url);

    // The project is read with the dialog; the task field is there when it has.
    await vi.waitFor(() => expect(api.calls('project').length).toBeGreaterThan(0));
    expect(within(dialog()).queryByRole('button', { name: 'From an Issue' })).toBeNull();
    expect(api.calls('issues')).toHaveLength(0);
  });

  it('reads nothing until the choice is opened, then says it is reading, then lists the Issues', async () => {
    const api = await openDialog();
    expect(api.calls('issues')).toHaveLength(0);
    api.respondNext('issues', 200, { state: 'loading', issues: [] });
    api.respondNext('issues', 200, { state: 'ready', issues: SUMMARIES });

    await userEvent.click(fromIssue());

    expect(fromIssue().getAttribute('aria-expanded')).toBe('true');
    expect(await within(chooser()).findByText('Reading the Issues from GitHub…')).toBeTruthy();
    const list = await within(chooser()).findByRole(
      'list',
      { name: 'Open Issues' },
      { timeout: 5_000 },
    );
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('#12');
    expect(items[0]!.textContent).toContain('Fix the login');
    expect(items[0]!.textContent).toContain('bug');
    expect(items[0]!.textContent).toContain('p1');
    expect(api.calls('issues')[0]!.query!.has('query')).toBe(false);
  });

  it('shows what an Issue holds as text: markup stays visible, no link or element is made from it', async () => {
    const api = await openDialog();
    await openChooser(api);

    const item = within(chooser()).getAllByRole('listitem')[1]!;

    expect(item.textContent).toContain('Add <b>pagination</b>');
    expect(item.querySelector('b')).toBeNull();
    expect(chooser().querySelector('a')).toBeNull();
    await expect(document.body).toHaveNoAxeViolations();
  });

  it('searches by title after the typing pauses, and says when nothing matches', async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issues', 200, { state: 'ready', issues: [] });

    await userEvent.type(within(chooser()).getByLabelText('Search by title'), 'login');

    expect(
      await within(chooser()).findByText(
        'No open Issues have that in the title.',
        {},
        { timeout: 5_000 },
      ),
    ).toBeTruthy();
    const queries = api.calls('issues').map((call) => call.query!.get('query'));
    // The first read has no search, and typing five letters made one read, not five.
    expect(queries).toEqual([null, 'login']);
  });

  it('does not start the run when Enter is pressed in the search field', async () => {
    const api = await openDialog();
    await openChooser(api);

    await userEvent.type(within(chooser()).getByLabelText('Search by title'), 'x{Enter}');

    expect(api.calls('start')).toHaveLength(0);
  });

  it('fills the Task with the title, a blank line and the text, and keeps it editable', async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'loading', issue: null });
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });

    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));

    await vi.waitFor(
      () => expect(taskInput().value).toBe('Fix the login\n\nIt breaks on **Safari**.'),
      { timeout: 5_000 },
    );
    expect(api.calls('issue')[0]!.number).toBe('12');
    expect(screen.queryByRole('group', { name: 'Choose an Issue' })).toBeNull();
    expect(within(dialog()).getByTestId('issue-note').textContent).toContain(
      'The Task was taken from Issue #12: Fix the login.',
    );
    expect(document.activeElement).toBe(taskInput());
    await userEvent.type(taskInput(), ' And more.');
    expect(taskInput().value.endsWith('And more.')).toBe(true);
  });

  it('starts the Run with the number of the Issue and the Task as edited, never the Issue text', async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });
    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));
    await vi.waitFor(() => expect(taskInput().value).toContain('Fix the login'));
    await userEvent.clear(taskInput());
    await userEvent.type(taskInput(), 'Only fix the Safari part');

    await userEvent.click(startButton());

    await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(api.calls('start')[0]!.body).toEqual({
      task: 'Only fix the Safari part',
      agent: 'default-claude-code',
      issue: { number: 12 },
    });
  });

  it('starts a Workflow Run from an Issue too', async () => {
    const api = fakeRunsApi([]);
    api.setRepositoryUrl(GITHUB);
    api.setWorkflows([
      { name: 'build-and-review', description: null, usable: true, notUsableReason: null },
    ] as never);
    renderRuns();
    await userEvent.click(within(section()).getByRole('button', { name: 'New run' }));
    await vi.waitFor(() => expect(within(dialog()).queryByText('Checking the agents…')).toBeNull());
    await userEvent.selectOptions(
      within(dialog()).getByLabelText('Agent or Workflow'),
      'workflow:build-and-review',
    );
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });
    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));
    await vi.waitFor(() => expect(taskInput().value).toContain('Fix the login'));

    await userEvent.click(startButton());

    await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(api.calls('start')[0]!.body).toMatchObject({
      workflow: 'build-and-review',
      issue: { number: 12 },
    });
  });

  it('says the text was cut when the Issue was longer than a Task allows', async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'ready', issue: { ...ISSUE, bodyCut: true } });

    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));

    const note = await within(dialog()).findByTestId('issue-note');
    expect(note.textContent).toContain('was longer than a Task allows and was cut');
  });

  it('finds an Issue by its number, and refuses a number that is not one without asking', async () => {
    const api = await openDialog();
    await openChooser(api);
    const field = within(chooser()).getByLabelText('Or an Issue by its number');
    for (const bad of ['0', 'abc', '1.5', '2147483648', '']) {
      await userEvent.clear(field);
      if (bad) await userEvent.type(field, bad);
      await userEvent.click(within(chooser()).getByRole('button', { name: 'Use Issue' }));
      expect((await within(chooser()).findByRole('alert')).textContent).toContain(
        "Enter the Issue's number",
      );
      expect(field.getAttribute('aria-invalid')).toBe('true');
    }
    expect(api.calls('issue')).toHaveLength(0);
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });

    await userEvent.clear(field);
    await userEvent.type(field, '#12{Enter}');

    await vi.waitFor(() => expect(taskInput().value).toContain('Fix the login'));
    expect(api.calls('issue')[0]!.number).toBe('12');
    expect(api.calls('start')).toHaveLength(0);
  });

  it('says why the list cannot be read, and keeps the Task to be typed by hand', async () => {
    const api = await openDialog();
    api.respondNext('issues', 200, {
      state: 'failed',
      reason: 'No agent worker is connected, so the Issues cannot be read now.',
      issues: [],
    });
    await userEvent.click(fromIssue());

    const alert = await within(chooser()).findByRole('alert');
    expect(alert.textContent).toContain('No agent worker is connected');
    expect(within(chooser()).getByText('You can still type the Task by hand.')).toBeTruthy();
    await expect(document.body).toHaveNoAxeViolations();

    await userEvent.type(taskInput(), 'Fix it myself');
    await userEvent.click(startButton());
    await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(api.calls('start')[0]!.body).toEqual({
      task: 'Fix it myself',
      agent: 'default-claude-code',
    });
  });

  it('reads again on Try again', async () => {
    const api = await openDialog();
    api.respondNext('issues', 200, {
      state: 'failed',
      reason: 'GitHub asked to wait.',
      issues: [],
    });
    await userEvent.click(fromIssue());
    await within(chooser()).findByRole('alert');
    // The first answer goes to the request that asks again (refresh=1), the second to the read.
    api.respondNext('issues', 200, { state: 'loading', issues: [] });
    api.respondNext('issues', 200, { state: 'ready', issues: SUMMARIES });

    await userEvent.click(within(chooser()).getByRole('button', { name: 'Try again' }));

    expect(await within(chooser()).findByRole('list', { name: 'Open Issues' })).toBeTruthy();
    expect(api.calls('issues')[1]!.query!.get('refresh')).toBe('1');
    expect(api.calls('issues')[2]!.query!.has('refresh')).toBe(false);
  });

  it('shows the API detail when the list request is refused, and no raw body', async () => {
    const api = await openDialog();
    api.respondNext(
      'issues',
      409,
      problem(409, 'Issues not available', "The project's repository is not on GitHub."),
    );
    await userEvent.click(fromIssue());

    expect((await within(chooser()).findByRole('alert')).textContent).toContain('not on GitHub');
  });

  it('says that the title search covers the newest 500 Issues and the number any open one', async () => {
    const api = await openDialog();
    await openChooser(api);

    expect(within(chooser()).getByText(/newest 500 open Issues/)).toBeTruthy();
    expect(
      within(chooser()).getByLabelText('Search by title').getAttribute('aria-describedby'),
    ).toBeTruthy();
  });

  it('says why one Issue cannot be read and offers Try again', async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, {
      state: 'failed',
      reason: 'Issue #99 was not found in acme/shop.',
      issue: null,
    });
    const field = within(chooser()).getByLabelText('Or an Issue by its number');
    await userEvent.type(field, '99');
    await userEvent.click(within(chooser()).getByRole('button', { name: 'Use Issue' }));

    const alerts = await within(chooser()).findAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent).join(' ')).toContain(
      'Issue #99: Issue #99 was not found in acme/shop.',
    );
    api.respondNext('issue', 200, { state: 'loading', issue: null });
    api.respondNext('issue', 200, { state: 'ready', issue: { ...ISSUE, number: 99 } });

    await userEvent.click(within(chooser()).getByRole('button', { name: 'Try again' }));

    await vi.waitFor(() => expect(taskInput().value).toContain('Fix the login'));
  });

  it("removes the link on 'Don't link the Issue', and the run starts without it", async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });
    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));
    const note = await within(dialog()).findByTestId('issue-note');

    await userEvent.click(within(note).getByRole('button', { name: "Don't link the Issue" }));
    await userEvent.click(startButton());

    await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(api.calls('start')[0]!.body).not.toHaveProperty('issue');
    expect(api.calls('start')[0]!.body).toMatchObject({
      task: expect.stringContaining('Fix the login'),
    });
  });

  it("shows the API's refusal of the Issue beside it and keeps the dialog", async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });
    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));
    await within(dialog()).findByTestId('issue-note');
    api.respondNext('start', 422, {
      type: 'about:blank',
      title: 'Unprocessable Entity',
      status: 422,
      detail: 'The request is invalid.',
      errors: [{ path: 'issue', message: 'Choose the Issue again: Studio has not read it.' }],
    });

    await userEvent.click(startButton());

    expect(
      (await within(dialog()).findByText(/Choose the Issue again/)).getAttribute('class'),
    ).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'New run' })).toBeTruthy();
  });

  it('forgets the Issue and the open chooser when the dialog is closed and opened again', async () => {
    const api = await openDialog();
    await openChooser(api);
    api.respondNext('issue', 200, { state: 'ready', issue: ISSUE });
    await userEvent.click(within(chooser()).getByRole('button', { name: /#12 Fix the login/ }));
    await within(dialog()).findByTestId('issue-note');

    await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(within(section()).getByRole('button', { name: 'New run' }));
    await vi.waitFor(() => expect(within(dialog()).queryByText('Checking the agents…')).toBeNull());

    expect(within(dialog()).queryByTestId('issue-note')).toBeNull();
    expect(within(dialog()).queryByRole('group', { name: 'Choose an Issue' })).toBeNull();
    expect(taskInput().value).toBe('');
  });

  it('is operable by keyboard: the button opens the chooser, the list items are buttons in tab order', async () => {
    const api = await openDialog();
    api.respondNext('issues', 200, { state: 'ready', issues: SUMMARIES });
    fromIssue().focus();

    await userEvent.keyboard('{Enter}');

    const list = await within(chooser()).findByRole('list', { name: 'Open Issues' });
    const buttons = within(list).getAllByRole('button');
    expect(buttons).toHaveLength(2);
    await userEvent.tab();
    expect(document.activeElement).toBe(within(chooser()).getByLabelText('Search by title'));
    await userEvent.tab();
    expect(document.activeElement).toBe(buttons[0]);
  });
});
