import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionsOverview, ProjectRuns } from '..';
import { aRun, fakeRunsApi, PROJECT } from './fake-runs-api';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

// A Run's Issue in the Runs list: a link in its row, and a filter that lives in the address.

const issue = (number: number) => ({
  number,
  title: 'Not shown in a list',
  url: `https://github.com/acme/shop/issues/${number}`,
});
const listIssue = (number: number) => ({ number, url: issue(number).url });

function renderOverview() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ExecutionsOverview />
    </QueryClientProvider>,
  );
}

function renderProject() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProjectRuns projectId={PROJECT.id} repository="ready" />
    </QueryClientProvider>,
  );
}

const rowsNow = () => within(screen.getByRole('list', { name: 'Runs' })).getAllByRole('listitem');
const rows = async () => {
  await screen.findByRole('list', { name: 'Runs' });
  return rowsNow();
};
const filterInput = () => screen.getByLabelText<HTMLInputElement>('Runs of Issue number');
const address = () => new URL(window.location.href);

beforeEach(() => {
  window.history.replaceState(null, '', '/executions');
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe.each([
  ['the Executions page', renderOverview],
  ["a project's Runs", renderProject],
])('the Issue of a Run on %s', (_name, renderList) => {
  it('shows #n as a link that opens GitHub safely, and nothing for a Run without an Issue', async () => {
    fakeRunsApi([
      aRun({ task: 'With an Issue', issue: listIssue(12) }),
      aRun({ task: 'Without', issue: null }),
    ]);
    const { container } = renderList();

    const [first, second] = await rows();
    const link = within(first!).getByRole('link', { name: /Issue #12/ });
    expect(link.getAttribute('href')).toBe('https://github.com/acme/shop/issues/12');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer noopener');
    expect(link.textContent).toContain('#12');
    expect(within(first!).getByRole('link', { name: 'With an Issue' })).toBeTruthy();
    expect(within(second!).queryByText(/Issue #/)).toBeNull();
    await expect(container).toHaveNoAxeViolations();
  });

  it('shows #n as plain text when the address is not an Issue page on GitHub', async () => {
    fakeRunsApi([
      aRun({ task: 'Odd', issue: { number: 12, url: 'https://evil.example/issues/12' } }),
    ]);
    renderList();

    const [row] = await rows();
    expect(within(row!).queryByRole('link', { name: /Issue #12/ })).toBeNull();
    expect(within(row!).getByText(/#12/)).toBeTruthy();
  });

  it('narrows the list to the Runs of one Issue, keeps it in the address and clears it', async () => {
    const api = fakeRunsApi([
      aRun({ task: 'Twelve', issue: listIssue(12) }),
      aRun({ task: 'Nine', issue: listIssue(9) }),
      aRun({ task: 'Plain', issue: null }),
    ]);
    renderList();
    await rows();

    await userEvent.type(filterInput(), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Show runs' }));

    await waitFor(() => expect(rowsNow()).toHaveLength(1));
    expect(within(rowsNow()[0]!).getByRole('link', { name: 'Twelve' })).toBeTruthy();
    expect(address().searchParams.get('issue')).toBe('12');
    const asked = api.calls(api.calls('runs').length > 0 ? 'runs' : 'projectRuns').at(-1)!;
    expect(asked.query!.get('issue')).toBe('12');
    expect(screen.getByText('Showing the runs of Issue #12.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Clear filter' }));

    await waitFor(() => expect(rowsNow()).toHaveLength(3));
    expect(address().searchParams.has('issue')).toBe(false);
    expect(filterInput().value).toBe('');
  });

  it('starts filtered when the address names an Issue, as after a reload or from a shared link', async () => {
    window.history.replaceState(null, '', '/executions?issue=9');
    fakeRunsApi([
      aRun({ task: 'Twelve', issue: listIssue(12) }),
      aRun({ task: 'Nine', issue: listIssue(9) }),
    ]);
    renderList();

    const only = await rows();
    expect(only).toHaveLength(1);
    expect(within(only[0]!).getByRole('link', { name: 'Nine' })).toBeTruthy();
    expect(filterInput().value).toBe('9');
  });

  it('says so, with one action to clear it, when no Run belongs to the Issue', async () => {
    window.history.replaceState(null, '', '/executions?issue=77');
    fakeRunsApi([aRun({ task: 'Twelve', issue: listIssue(12) })]);
    const { container } = renderList();

    expect(await screen.findByText('No runs of Issue #77')).toBeTruthy();
    await expect(container).toHaveNoAxeViolations();

    await userEvent.click(screen.getByRole('button', { name: 'Clear filter' }));

    expect(await screen.findByRole('link', { name: 'Twelve' })).toBeTruthy();
    expect(address().searchParams.has('issue')).toBe(false);
  });

  it.each(['abc', '0', '-3', '1.5', '2147483648', '12 34'])(
    'refuses %j without asking the API',
    async (text) => {
      const api = fakeRunsApi([aRun({ task: 'Twelve', issue: listIssue(12) })]);
      renderList();
      await rows();
      const before = api.calls('runs').length + api.calls('projectRuns').length;

      await userEvent.type(filterInput(), text);
      await userEvent.click(screen.getByRole('button', { name: 'Show runs' }));

      expect(await screen.findByRole('alert')).toHaveProperty(
        'textContent',
        "Enter the Issue's number, a whole number from 1.",
      );
      expect(filterInput().getAttribute('aria-invalid')).toBe('true');
      expect(api.calls('runs').length + api.calls('projectRuns').length).toBe(before);
      expect(address().searchParams.has('issue')).toBe(false);
    },
  );

  it('takes a typed #, and Enter in the field, as the same request', async () => {
    fakeRunsApi([
      aRun({ task: 'Twelve', issue: listIssue(12) }),
      aRun({ task: 'Nine', issue: listIssue(9) }),
    ]);
    renderList();
    await rows();

    await userEvent.type(filterInput(), '#9{Enter}');

    await waitFor(() => expect(rowsNow()).toHaveLength(1));
    expect(address().searchParams.get('issue')).toBe('9');
  });

  it('ignores a value in the address that is not an Issue number', async () => {
    window.history.replaceState(null, '', '/executions?issue=abc');
    const api = fakeRunsApi([aRun({ task: 'Twelve', issue: listIssue(12) })]);
    renderList();

    expect(await rows()).toHaveLength(1);
    expect(
      api.calls(api.calls('runs').length > 0 ? 'runs' : 'projectRuns')[0]!.query!.has('issue'),
    ).toBe(false);
  });

  it('follows the address when the operator goes back', async () => {
    fakeRunsApi([
      aRun({ task: 'Twelve', issue: listIssue(12) }),
      aRun({ task: 'Nine', issue: listIssue(9) }),
    ]);
    renderList();
    await rows();
    await userEvent.type(filterInput(), '12{Enter}');
    await waitFor(() => expect(rowsNow()).toHaveLength(1));

    act(() => {
      window.history.replaceState(null, '', '/executions');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await waitFor(() => expect(rowsNow()).toHaveLength(2));
    expect(filterInput().value).toBe('');
  });

  it('can be used by keyboard alone: the field, then the button, then the clear button', async () => {
    fakeRunsApi([aRun({ task: 'Twelve', issue: listIssue(12) })]);
    renderList();
    await rows();

    await userEvent.click(filterInput());
    await userEvent.keyboard('12');
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show runs' }));
    await userEvent.keyboard('{Enter}');

    expect(await screen.findByRole('button', { name: 'Clear filter' })).toBeTruthy();
  });
});

describe('the Issue of a Run whose list a Run row opens', () => {
  it('keeps the row opening the Run: the Issue link sits above the row link, not around it', async () => {
    fakeRunsApi([aRun({ task: 'With an Issue', issue: listIssue(12) })]);
    renderOverview();

    const [row] = await rows();
    const link = within(row!).getByRole('link', { name: /Issue #12/ });
    expect(link.className).toContain('relative');
    expect(link.className).toContain('z-10');
  });
});
