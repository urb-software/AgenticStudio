import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toast } from '@/shared/ui/sonner';
import { McpServers } from '../features/mcp-servers/mcp-servers';
import { fakeMcpApi, problem, server } from './fake-mcp-api';

// The token of an MCP server: write only. The form takes it, the registry says only that one is
// set, and nothing on the page ever shows it again. Test values only.

const TOKEN = 'fake-token-1';
const NOTE = /An agent in a Run can read this token/;

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <McpServers />
      <Toaster />
    </QueryClientProvider>,
  );
}

const list = () => screen.findByRole('list', { name: 'MCP servers' });

afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
});

describe('the token in the MCP view', () => {
  describe('adding a server with a token', () => {
    async function openAdd() {
      renderView();
      await screen.findByText('No MCP servers yet');
      await userEvent.click(screen.getAllByRole('button', { name: 'Add server' })[0]!);
      const dialog = await screen.findByRole('dialog', { name: 'Add MCP server' });
      await userEvent.type(within(dialog).getByLabelText('Name'), 'docs');
      await userEvent.type(within(dialog).getByLabelText('Address'), 'https://mcp.example.com/mcp');
      return dialog;
    }

    it('takes the token as a hidden value the browser does not remember', async () => {
      fakeMcpApi();
      const dialog = await openAdd();

      const field = within(dialog).getByLabelText('Token (optional)') as HTMLInputElement;

      expect(field.type).toBe('password');
      expect(field.autocomplete).toBe('off');
      expect(within(dialog).getByText(/never shown again/)).toBeTruthy();
    });

    it('shows the note only while a token is entered', async () => {
      fakeMcpApi();
      const dialog = await openAdd();
      expect(within(dialog).queryByText(NOTE)).toBeNull();

      const field = within(dialog).getByLabelText('Token (optional)');
      await userEvent.type(field, TOKEN);
      expect(within(dialog).getByText(NOTE)).toBeTruthy();
      expect(within(dialog).getByText(/narrow, read-only and revocable/)).toBeTruthy();
      expect(within(dialog).getByText(/revocable/)).toBeTruthy();

      await userEvent.clear(field);
      expect(within(dialog).queryByText(NOTE)).toBeNull();
    });

    it('sends the token, then says only that one is set, never showing it', async () => {
      const api = fakeMcpApi();
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Token (optional)'), TOKEN);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      const item = within(await list()).getAllByRole('listitem')[0]!;
      expect(within(item).getByText('Token set')).toBeTruthy();
      expect(api.calls('POST')[0]?.body).toEqual({
        name: 'docs',
        url: 'https://mcp.example.com/mcp',
        token: TOKEN,
      });
      expect(document.body.textContent).not.toContain(TOKEN);
      expect(document.body.innerHTML).not.toContain(TOKEN);
    });

    it('sends no token when the field is left empty, and says no token is set', async () => {
      const api = fakeMcpApi();
      const dialog = await openAdd();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      const item = within(await list()).getAllByRole('listitem')[0]!;
      expect(within(item).queryByText('Token set')).toBeNull();
      expect(api.calls('POST')[0]?.body).toEqual({
        name: 'docs',
        url: 'https://mcp.example.com/mcp',
      });
    });

    it('shows the API reason for a token it refuses next to the token', async () => {
      const api = fakeMcpApi();
      api.respondNext(
        'POST',
        400,
        problem(400, 'Bad Request', [
          {
            path: 'token',
            message: 'The token must be printable ASCII characters without spaces.',
          },
        ]),
      );
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Token (optional)'), 'two words');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      expect(
        await within(dialog).findByText(
          'The token must be printable ASCII characters without spaces.',
        ),
      ).toBeTruthy();
      expect(within(dialog).getByLabelText('Token (optional)').getAttribute('aria-invalid')).toBe(
        'true',
      );
    });
  });

  describe('a server that has a token', () => {
    const withToken = () => server('docs', { hasToken: true });

    async function openEdit() {
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;
      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      return screen.findByRole('dialog', { name: 'Edit MCP server' });
    }

    it('is marked as having one in the registry, in words', async () => {
      fakeMcpApi([withToken(), server('wiki', {}, 2)]);
      renderView();

      const items = within(await list()).getAllByRole('listitem');
      expect(within(items[0]!).getByText('Token set')).toBeTruthy();
      expect(within(items[1]!).queryByText('Token set')).toBeNull();
    });

    it('offers to replace or remove the token and shows no value, not even an empty marker', async () => {
      fakeMcpApi([withToken()]);
      const dialog = await openEdit();

      const field = within(dialog).getByLabelText('New token') as HTMLInputElement;
      expect(field.value).toBe('');
      expect(within(dialog).getByText(/A token is set/)).toBeTruthy();
      expect(within(dialog).getByRole('checkbox', { name: 'Remove the token' })).toBeTruthy();
      expect(within(dialog).queryByText(NOTE)).toBeNull();
    });

    it('replaces the token: sends only the new one, and shows the note while it is typed', async () => {
      const api = fakeMcpApi([withToken()]);
      const dialog = await openEdit();

      await userEvent.type(within(dialog).getByLabelText('New token'), 'fake-token-2');
      expect(within(dialog).getByText(NOTE)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')[0]?.body).toEqual({ token: 'fake-token-2' });
      expect(document.body.textContent).not.toContain('fake-token');
      const item = within(await list()).getAllByRole('listitem')[0]!;
      expect(within(item).getByText('Token set')).toBeTruthy();
    });

    it('removes the token with null, and the registry then says none is set', async () => {
      const api = fakeMcpApi([withToken()]);
      const dialog = await openEdit();

      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Remove the token' }));
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')[0]?.body).toEqual({ token: null });
      await waitFor(() => expect(screen.queryByText('Token set')).toBeNull());
    });

    it('ignores what was typed once the removal is chosen, and leaves the field off', async () => {
      const api = fakeMcpApi([withToken()]);
      const dialog = await openEdit();
      const field = within(dialog).getByLabelText('New token') as HTMLInputElement;
      await userEvent.type(field, 'fake-token-2');

      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Remove the token' }));

      expect(field.disabled).toBe(true);
      expect(field.value).toBe('');
      expect(within(dialog).queryByText(NOTE)).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')[0]?.body).toEqual({ token: null });
    });

    it('closes without a request when nothing was changed', async () => {
      const api = fakeMcpApi([withToken()]);
      const dialog = await openEdit();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')).toHaveLength(0);
    });
  });

  describe('a server without a token', () => {
    it('offers to set one, with the note while it is typed, and no removal', async () => {
      const api = fakeMcpApi([server('docs')]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;
      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit MCP server' });

      expect(within(dialog).queryByRole('checkbox', { name: 'Remove the token' })).toBeNull();
      await userEvent.type(within(dialog).getByLabelText('Token (optional)'), TOKEN);
      expect(within(dialog).getByText(NOTE)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')[0]?.body).toEqual({ token: TOKEN });
      expect(document.body.textContent).not.toContain(TOKEN);
    });
  });

  describe('accessibility', () => {
    it('has no axe violations in the add dialog with a token and the note', async () => {
      fakeMcpApi([server('docs', { hasToken: true })]);
      renderView();
      await list();
      await userEvent.click(screen.getAllByRole('button', { name: 'Add server' })[0]!);
      const dialog = await screen.findByRole('dialog', { name: 'Add MCP server' });
      await userEvent.type(within(dialog).getByLabelText('Token (optional)'), TOKEN);

      await expect(document.body).toHaveNoAxeViolations();
    });

    it('has no axe violations in the edit dialog of a server with a token, and with the removal chosen', async () => {
      fakeMcpApi([server('docs', { hasToken: true })]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;
      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit MCP server' });
      await expect(document.body).toHaveNoAxeViolations();

      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Remove the token' }));
      await expect(document.body).toHaveNoAxeViolations();
    });

    it('reaches the token field, the removal and the buttons with the keyboard alone', async () => {
      fakeMcpApi([server('docs', { hasToken: true })]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;
      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit MCP server' });
      within(dialog).getByLabelText('Address').focus();

      await userEvent.tab();
      expect(document.activeElement).toBe(within(dialog).getByLabelText('New token'));
      await userEvent.tab();
      const removal = within(dialog).getByRole('checkbox', { name: 'Remove the token' });
      expect(document.activeElement).toBe(removal);
      await userEvent.keyboard(' ');
      expect((removal as HTMLInputElement).checked).toBe(true);
      await userEvent.tab();
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
      await userEvent.tab();
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Save' }));
    });
  });
});
