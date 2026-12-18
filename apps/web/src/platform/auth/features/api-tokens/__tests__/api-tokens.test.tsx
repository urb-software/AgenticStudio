import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiTokens } from '../api-tokens';
import {
  fakeApiTokensApi,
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
      ).toEqual(['Name', 'Token', 'Scope', 'Reach', 'Created', 'Expires', 'Last used', 'Status']);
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
});
