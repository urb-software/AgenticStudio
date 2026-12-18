import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiTokens } from '../api-tokens';
import {
  fakeApiTokensApi,
  historyItem,
  PROJECT_A,
  PROJECT_B,
  problem,
  token,
  TOKEN_VALUE,
} from './fake-api-tokens-api';

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <ApiTokens />
    </QueryClientProvider>,
  );
  return { client, ...view };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const DAY = 86_400_000;

describe('the API tokens screen', () => {
  describe('the list', () => {
    it('invites the operator to create a first token', async () => {
      fakeApiTokensApi();
      renderScreen();

      expect(await screen.findByText('No API tokens yet')).toBeTruthy();
      expect(screen.getAllByRole('button', { name: 'Create token' }).length).toBeGreaterThan(0);
    });

    it('shows every column of a token: name, first characters, scope, reach, created, expiry, last used and status', async () => {
      fakeApiTokensApi([
        token('CI', { expiresAt: new Date(Date.now() + 4.5 * DAY).toISOString() }),
        token('Listed', {
          reach: {
            kind: 'listed',
            projects: [
              { id: PROJECT_A, name: 'Alpha' },
              { id: PROJECT_B, name: 'Beta' },
            ],
          },
          lastUsedAt: new Date(Date.now() - 3_600_000).toISOString(),
        }),
      ]);
      renderScreen();

      const table = await screen.findByRole('table', { name: 'API tokens' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual([
        'Name',
        'Token',
        'Scope',
        'Reach',
        'Created',
        'Expires',
        'Last used',
        'Status',
        'Actions',
      ]);
      const ci = within(table).getByRole('row', { name: /^CI/ });
      expect(within(ci).getByText('sat_AbCd…')).toBeTruthy();
      expect(within(ci).getByText('read')).toBeTruthy();
      expect(within(ci).getByText('All Projects')).toBeTruthy();
      expect(within(ci).getByText('2h ago')).toBeTruthy();
      expect(within(ci).getByText('expires in 5 days')).toBeTruthy();
      expect(within(ci).getByLabelText('Never used')).toBeTruthy();
      expect(within(ci).getByText('Active')).toBeTruthy();
      const listed = within(table).getByRole('row', { name: /^Listed/ });
      expect(within(listed).getByText('Alpha, Beta')).toBeTruthy();
      expect(within(listed).getByText('1h ago')).toBeTruthy();
    });

    it('marks an expired token as expired', async () => {
      fakeApiTokensApi([
        token('Old', { status: 'expired', expiresAt: new Date(Date.now() - DAY).toISOString() }),
      ]);
      renderScreen();

      const row = await screen.findByRole('row', { name: /^Old/ });
      expect(within(row).getByText('Expired')).toBeTruthy();
      expect(within(row).getByText('expired')).toBeTruthy();
    });

    it('says token access is switched off, with or without tokens, and not while it is on', async () => {
      fakeApiTokensApi([token('CI')], false);
      const first = renderScreen();
      expect(await screen.findByText('Token access is switched off')).toBeTruthy();
      expect(screen.getByRole('table', { name: 'API tokens' })).toBeTruthy();
      first.unmount();

      fakeApiTokensApi([], false);
      const second = renderScreen();
      expect(await screen.findByText('Token access is switched off')).toBeTruthy();
      second.unmount();

      fakeApiTokensApi([token('CI')], true);
      renderScreen();
      await screen.findByRole('table', { name: 'API tokens' });
      expect(screen.queryByText('Token access is switched off')).toBeNull();
    });

    it('offers a retry when the list cannot be loaded', async () => {
      fakeApiTokensApi().failList();
      renderScreen();

      expect(await screen.findByText("Couldn't load the API tokens")).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    });
  });

  describe('creating a token', () => {
    async function openDialog() {
      await userEvent.click((await screen.findAllByRole('button', { name: 'Create token' }))[0]!);
      return screen.findByRole('dialog');
    }

    it('sends the name, all Projects and an expiry 30 days away by default', async () => {
      const api = fakeApiTokensApi();
      renderScreen();
      const dialog = await openDialog();

      await userEvent.type(within(dialog).getByLabelText('Name'), '  CI agent ');
      const before = Date.now();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

      await waitFor(() => expect(api.created()).toHaveLength(1));
      const sent = api.created()[0]!;
      expect(sent.name).toBe('CI agent');
      expect(sent.projects).toBe('all');
      const days = (new Date(sent.expiresAt).getTime() - before) / DAY;
      expect(days).toBeGreaterThan(29.99);
      expect(days).toBeLessThan(30.01);
    });

    it('sends the chosen Projects and a custom date', async () => {
      const api = fakeApiTokensApi();
      renderScreen();
      const dialog = await openDialog();

      await userEvent.type(within(dialog).getByLabelText('Name'), 'two');
      await userEvent.click(within(dialog).getByLabelText('Selected Projects'));
      await userEvent.click(await within(dialog).findByLabelText('Beta'));
      await userEvent.selectOptions(within(dialog).getByLabelText('Expires'), 'custom');
      const target = new Date(Date.now() + 10 * DAY);
      const date = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
      await userEvent.type(within(dialog).getByLabelText('Expiry date'), date);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

      await waitFor(() => expect(api.created()).toHaveLength(1));
      expect(api.created()[0]!.projects).toEqual([PROJECT_B]);
      expect(new Date(api.created()[0]!.expiresAt).getDate()).toBe(target.getDate());
    });

    it('asks for what is missing before sending anything', async () => {
      const api = fakeApiTokensApi();
      renderScreen();
      const dialog = await openDialog();

      await userEvent.click(within(dialog).getByLabelText('Selected Projects'));
      await userEvent.selectOptions(within(dialog).getByLabelText('Expires'), 'custom');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

      expect(await within(dialog).findByText('Enter a name for the token.')).toBeTruthy();
      expect(
        within(dialog).getByText('Choose at least one Project, or all Projects.'),
      ).toBeTruthy();
      expect(
        within(dialog).getByText('Choose a date in the future, up to 1 year away.'),
      ).toBeTruthy();
      expect(api.created()).toEqual([]);
    });

    it('shows the value once with a copy button and a note, and the list does not hold it', async () => {
      fakeApiTokensApi();
      const { container } = renderScreen();
      const dialog = await openDialog();
      await userEvent.type(within(dialog).getByLabelText('Name'), 'CI');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

      const created = await screen.findByRole('dialog');
      expect(within(created).getByTestId('api-token-value').textContent).toBe(TOKEN_VALUE);
      expect(within(created).getByRole('button', { name: 'Copy the token' })).toBeTruthy();
      expect(within(created).getByText(/won't be shown again/)).toBeTruthy();

      await userEvent.click(within(created).getByRole('button', { name: 'Done' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.body.textContent).not.toContain(TOKEN_VALUE);
      expect(await screen.findByRole('row', { name: /^CI/ })).toBeTruthy();
      expect(container.textContent).not.toContain(TOKEN_VALUE);
    });

    it('clears the value when the dialog is closed with Escape, and a new dialog starts empty', async () => {
      fakeApiTokensApi();
      renderScreen();
      const dialog = await openDialog();
      await userEvent.type(within(dialog).getByLabelText('Name'), 'CI');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));
      await screen.findByTestId('api-token-value');

      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await userEvent.click((await screen.findAllByRole('button', { name: 'Create token' }))[0]!);

      const again = await screen.findByRole('dialog');
      expect(within(again).queryByTestId('api-token-value')).toBeNull();
      expect((within(again).getByLabelText('Name') as HTMLInputElement).value).toBe('');
      expect(document.body.textContent).not.toContain(TOKEN_VALUE);
    });

    it("shows the API's refusal next to its field and keeps the form", async () => {
      const api = fakeApiTokensApi();
      api.refuseNextCreate(
        409,
        problem(409, 'An active token already has this name.', [
          { path: 'name', message: 'An active token already has this name.' },
        ]),
      );
      renderScreen();
      const dialog = await openDialog();
      await userEvent.type(within(dialog).getByLabelText('Name'), 'CI');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

      expect(
        await within(dialog).findByText('An active token already has this name.'),
      ).toBeTruthy();
      expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('CI');
      expect(within(dialog).queryByTestId('api-token-value')).toBeNull();
    });

    it('shows a refusal that is no field error as a message in the dialog', async () => {
      const api = fakeApiTokensApi();
      api.refuseNextCreate(409, problem(409, 'At most 20 tokens can be active.'));
      renderScreen();
      const dialog = await openDialog();
      await userEvent.type(within(dialog).getByLabelText('Name'), 'CI');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

      expect(await within(dialog).findByText('At most 20 tokens can be active.')).toBeTruthy();
    });
  });

  describe('revoking', () => {
    const table = async () => screen.findByRole('table', { name: 'API tokens' });

    it('offers Revoke on an active token only, and no way back for a revoked one', async () => {
      fakeApiTokensApi([
        token('Live'),
        token('Gone', {
          status: 'revoked',
          revokedAt: new Date(Date.now() - 3_600_000).toISOString(),
        }),
        token('Old', { status: 'expired', expiresAt: new Date(Date.now() - DAY).toISOString() }),
      ]);
      renderScreen();
      const list = await table();

      expect(
        within(within(list).getByRole('row', { name: /^Live/ })).getByRole('button', {
          name: 'Revoke Live',
        }),
      ).toBeTruthy();
      const gone = within(list).getByRole('row', { name: /^Gone/ });
      expect(within(gone).queryByRole('button', { name: /^Revoke/ })).toBeNull();
      expect(
        within(within(list).getByRole('row', { name: /^Old/ })).queryByRole('button', {
          name: /^Revoke/,
        }),
      ).toBeNull();
    });

    it('shows a revoked token as revoked, with the time', async () => {
      const revokedAt = new Date(Date.now() - 3_600_000).toISOString();
      fakeApiTokensApi([token('Gone', { status: 'revoked', revokedAt })]);
      renderScreen();

      const row = await screen.findByRole('row', { name: /^Gone/ });
      expect(within(row).getByText('Revoked')).toBeTruthy();
      const time = row.querySelector(`time[datetime="${revokedAt}"]`);
      expect(time?.textContent).toBe('1h ago');
    });

    it('asks first, names the token, and revokes nothing when cancelled', async () => {
      const api = fakeApiTokensApi([token('CI')]);
      renderScreen();
      const row = await screen.findByRole('row', { name: /^CI/ });

      await userEvent.click(within(row).getByRole('button', { name: 'Revoke CI' }));

      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText(/CI/)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(api.revoked()).toEqual([]);
      expect(within(row).getByText('Active')).toBeTruthy();
    });

    it('revokes the token after the confirmation and shows it revoked', async () => {
      const live = token('CI');
      const api = fakeApiTokensApi([live]);
      renderScreen();
      const row = await screen.findByRole('row', { name: /^CI/ });
      await userEvent.click(within(row).getByRole('button', { name: 'Revoke CI' }));
      const dialog = await screen.findByRole('alertdialog');

      await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke token' }));

      await waitFor(() => expect(api.revoked()).toEqual([live.id]));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      const after = await screen.findByRole('row', { name: /^CI/ });
      expect(await within(after).findByText('Revoked')).toBeTruthy();
      expect(within(after).queryByRole('button', { name: 'Revoke CI' })).toBeNull();
    });

    it('keeps the dialog open with the reason when revoking fails', async () => {
      const api = fakeApiTokensApi([token('CI')]);
      api.failRevoke();
      renderScreen();
      const row = await screen.findByRole('row', { name: /^CI/ });
      await userEvent.click(within(row).getByRole('button', { name: 'Revoke CI' }));
      const dialog = await screen.findByRole('alertdialog');

      await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke token' }));

      expect(await within(dialog).findByText('boom')).toBeTruthy();
      expect(screen.getByRole('alertdialog')).toBeTruthy();
    });

    it('offers Revoke all tokens only while a token is active', async () => {
      fakeApiTokensApi([token('Gone', { status: 'revoked', revokedAt: new Date().toISOString() })]);
      renderScreen();
      await table();

      expect(screen.queryByRole('button', { name: 'Revoke all tokens' })).toBeNull();
    });

    it('names how many active tokens Revoke all will revoke, not counting expired or revoked ones', async () => {
      const api = fakeApiTokensApi([
        token('a'),
        token('bb'),
        token('Old', { status: 'expired', expiresAt: new Date(Date.now() - DAY).toISOString() }),
        token('Gone', { status: 'revoked', revokedAt: new Date().toISOString() }),
      ]);
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Revoke all tokens' }));

      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText(/2 active tokens/)).toBeTruthy();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke 2 tokens' }));

      await waitFor(() => expect(api.revokeAllCalls()).toBe(1));
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Revoke all tokens' })).toBeNull(),
      );
      expect(within(await table()).getAllByText('Revoked')).toHaveLength(3);
    });

    it("names the token on every row's Revoke button, so a screen reader can tell them apart", async () => {
      fakeApiTokensApi([token('CI'), token('Deploy')]);
      renderScreen();
      await table();

      expect(screen.getByRole('button', { name: 'Revoke CI' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Revoke Deploy' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
    });

    it('returns keyboard focus to the Create token button once a revoke has succeeded', async () => {
      fakeApiTokensApi([token('CI')]);
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Revoke CI' }));
      const dialog = await screen.findByRole('alertdialog');

      await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke token' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getAllByRole('button', { name: 'Create token' })[0],
        ),
      );
    });

    it('returns keyboard focus to the Create token button once Revoke all has succeeded', async () => {
      fakeApiTokensApi([token('a'), token('bb')]);
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Revoke all tokens' }));
      const dialog = await screen.findByRole('alertdialog');

      await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke 2 tokens' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getAllByRole('button', { name: 'Create token' })[0],
        ),
      );
    });

    it('leaves focus on the Revoke button it came from when the dialog is cancelled', async () => {
      fakeApiTokensApi([token('CI')]);
      renderScreen();
      const button = await screen.findByRole('button', { name: 'Revoke CI' });
      await userEvent.click(button);
      const dialog = await screen.findByRole('alertdialog');

      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(document.activeElement).toBe(button));
    });

    it('says "they stop working" for many tokens and "it" for one', async () => {
      fakeApiTokensApi([token('a'), token('bb')]);
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Revoke all tokens' }));
      const all = await screen.findByRole('alertdialog');

      expect(within(all).getByText(/Anything using them stops working at once/)).toBeTruthy();
      expect(within(all).getByText(/Revoked tokens cannot be used again/)).toBeTruthy();
      await userEvent.click(within(all).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await userEvent.click(screen.getByRole('button', { name: 'Revoke a' }));

      const one = await screen.findByRole('alertdialog');
      expect(within(one).getByText(/Anything using it stops working at once/)).toBeTruthy();
    });

    it('says "1 active token" for one, and revokes nothing when cancelled', async () => {
      const api = fakeApiTokensApi([token('a')]);
      renderScreen();
      await userEvent.click(await screen.findByRole('button', { name: 'Revoke all tokens' }));

      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText(/1 active token\b/)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(api.revokeAllCalls()).toBe(0);
    });
  });

  describe('the history of a token', () => {
    const openHistory = async (name: string) => {
      const button = await screen.findByRole('button', { name: `History of ${name}` });
      await userEvent.click(button);
      return button;
    };

    it('stays closed until asked, then shows time, action, result, reason, Project and IP, newest first', async () => {
      const ci = token('CI');
      const api = fakeApiTokensApi([ci], true, {
        [ci.id]: [
          historyItem({
            action: 'request.denied',
            reason: 'not_found_or_outside_reach',
            project: { id: PROJECT_A, name: 'Alpha' },
            ip: '198.51.100.4',
            occurredAt: new Date(Date.now() - 60_000).toISOString(),
          }),
          historyItem({
            action: 'token.created',
            result: 'ok',
            reason: null,
            ip: '203.0.113.9',
            occurredAt: new Date(Date.now() - 7_200_000).toISOString(),
          }),
        ],
      });
      renderScreen();
      const button = await screen.findByRole('button', { name: 'History of CI' });
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(api.historyReads()).toEqual([]);

      await userEvent.click(button);

      const history = await screen.findByRole('table', { name: 'History of CI' });
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(
        within(history)
          .getAllByRole('columnheader')
          .map((cell) => cell.textContent),
      ).toEqual(['Time', 'Action', 'Result', 'Reason', 'Project', 'IP']);
      const [denied, created] = within(history).getAllByRole('row').slice(1);
      expect(within(denied!).getByText('Request denied')).toBeTruthy();
      expect(within(denied!).getByText('Denied')).toBeTruthy();
      expect(within(denied!).getByText("Not found, or outside the token's reach")).toBeTruthy();
      expect(within(denied!).getByText('Alpha')).toBeTruthy();
      expect(within(denied!).getByText('198.51.100.4')).toBeTruthy();
      expect(within(denied!).getByText('1m ago')).toBeTruthy();
      expect(within(created!).getByText('Created')).toBeTruthy();
      expect(within(created!).getByText('OK')).toBeTruthy();
      expect(within(created!).getByText('203.0.113.9')).toBeTruthy();
      expect(api.historyReads()).toEqual([{ id: ci.id, before: null }]);
    });

    it('closes again, and says so when a token has no history', async () => {
      const ci = token('CI');
      fakeApiTokensApi([ci], true, { [ci.id]: [] });
      renderScreen();
      const button = await openHistory('CI');

      expect(await screen.findByText('No history yet.')).toBeTruthy();
      await userEvent.click(button);

      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByText('No history yet.')).toBeNull();
    });

    it('shows an unknown action as it is, a deleted Project as such, and no Project as a dash', async () => {
      const ci = token('CI');
      fakeApiTokensApi([ci], true, {
        [ci.id]: [
          historyItem({ action: 'run.started', result: 'ok', reason: null }),
          historyItem({ project: { id: PROJECT_B, name: null }, reason: 'expired' }),
        ],
      });
      renderScreen();
      await openHistory('CI');

      const history = await screen.findByRole('table', { name: 'History of CI' });
      expect(within(history).getByText('run.started')).toBeTruthy();
      expect(within(history).getByText('Deleted Project')).toBeTruthy();
      expect(within(history).getByText('Token expired')).toBeTruthy();
      expect(within(history).getAllByLabelText('No Project')).toHaveLength(1);
    });

    it('reads older rows page by page with Show older', async () => {
      const ci = token('CI');
      const rows = [1, 2, 3, 4, 5].map((n) =>
        historyItem({ id: `00000000-0000-4000-8000-00000000000${n}`, ip: `198.51.100.${n}` }),
      );
      const api = fakeApiTokensApi([ci], true, { [ci.id]: rows }, 2);
      renderScreen();
      await openHistory('CI');
      const history = await screen.findByRole('table', { name: 'History of CI' });
      expect(within(history).getAllByRole('row')).toHaveLength(3);

      await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
      await waitFor(() => expect(within(history).getAllByRole('row')).toHaveLength(5));
      await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
      await waitFor(() => expect(within(history).getAllByRole('row')).toHaveLength(6));

      expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
      expect(api.historyReads().map((read) => read.before)).toEqual([null, '2', '4']);
    });

    it('offers a retry when the history cannot be loaded', async () => {
      const ci = token('CI');
      const api = fakeApiTokensApi([ci]);
      api.failHistory();
      renderScreen();
      await openHistory('CI');

      expect(await screen.findByText("Couldn't load the history")).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    });

    it('reads the history again after the token is revoked', async () => {
      const ci = token('CI');
      const api = fakeApiTokensApi([ci], true, { [ci.id]: [historyItem()] });
      renderScreen();
      await openHistory('CI');
      await screen.findByRole('table', { name: 'History of CI' });

      await userEvent.click(screen.getByRole('button', { name: 'Revoke CI' }));
      const dialog = await screen.findByRole('alertdialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke token' }));

      await waitFor(() => expect(api.historyReads().length).toBeGreaterThanOrEqual(2));
    });
  });

  it('shows a refusal at an index of the Projects field next to Projects', async () => {
    const api = fakeApiTokensApi();
    api.refuseNextCreate(
      400,
      problem(400, 'The request is invalid.', [
        { path: 'projects.0', message: 'A chosen Project is not valid.' },
      ]),
    );
    renderScreen();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Create token' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'CI');
    await userEvent.click(within(dialog).getByLabelText('Selected Projects'));
    await userEvent.click(await within(dialog).findByLabelText('Beta'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create token' }));

    expect(await within(dialog).findByText('A chosen Project is not valid.')).toBeTruthy();
  });
});
