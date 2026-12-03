import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toast } from '@/shared/ui/sonner';
import { McpServers } from '../features/mcp-servers/mcp-servers';
import { failedCheck, fakeMcpApi, passedCheck, problem, server } from './fake-mcp-api';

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

describe('the MCP view', () => {
  describe('listing', () => {
    it('invites the operator to register a first server', async () => {
      fakeMcpApi();
      renderView();

      expect(await screen.findByText('No MCP servers yet')).toBeTruthy();
      expect(screen.getAllByRole('button', { name: 'Add server' }).length).toBeGreaterThan(0);
    });

    it('lists the servers by name with their address and no check yet', async () => {
      fakeMcpApi([server('wiki', {}, 2), server('docs', {}, 1)]);
      renderView();

      const items = within(await list()).getAllByRole('listitem');
      expect(items.map((item) => within(item).getByText(/^(docs|wiki)$/).textContent)).toEqual([
        'docs',
        'wiki',
      ]);
      expect(within(items[0]!).getByText('https://docs.example.com/mcp')).toBeTruthy();
      expect(within(items[0]!).getByText('Not checked yet.')).toBeTruthy();
    });

    it('shows a passed check with the tools it listed, name and description', async () => {
      fakeMcpApi([
        server('docs', {
          lastCheck: passedCheck([
            { name: 'search', description: 'Looks things up' },
            { name: 'fetch', description: '' },
          ]),
        }),
      ]);
      renderView();

      const item = within(await list()).getAllByRole('listitem')[0]!;
      expect(within(item).getByText('Connected')).toBeTruthy();
      await userEvent.click(within(item).getByText('2 tools'));
      const tools = within(item).getByRole('list', { name: 'Tools of docs' });
      expect(within(tools).getByText('search')).toBeTruthy();
      expect(within(tools).getByText('Looks things up')).toBeTruthy();
      expect(within(tools).getByText('fetch')).toBeTruthy();
    });

    it('shows a failed check with the reason', async () => {
      fakeMcpApi([server('docs', { lastCheck: failedCheck('The connection was refused.') })]);
      renderView();

      const item = within(await list()).getAllByRole('listitem')[0]!;
      expect(within(item).getByText('Failed')).toBeTruthy();
      expect(within(item).getByText('The connection was refused.')).toBeTruthy();
    });

    it('shows what a server returned as plain text, never as markup', async () => {
      const description = '<img src=x onerror="alert(1)"> **bold** [link](javascript:alert(1))';
      fakeMcpApi([
        server('docs', {
          lastCheck: passedCheck([{ name: '<b>tool</b>', description }]),
        }),
      ]);
      const { container } = renderView();

      await userEvent.click(await screen.findByText('1 tool'));

      expect(screen.getByText(description)).toBeTruthy();
      expect(screen.getByText('<b>tool</b>')).toBeTruthy();
      expect(container.querySelector('img, b, a[href^="javascript"]')).toBeNull();
      expect(container.querySelector('strong')).toBeNull();
    });

    it('says when the list cannot be read and reads it again on Retry', async () => {
      const api = fakeMcpApi([server('docs')]);
      api.respondNext('GET', 500, problem(500, 'Internal Server Error'));
      renderView();

      expect(await screen.findByText("Couldn't load the MCP servers")).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await list()).toBeTruthy();
    });
  });

  describe('adding', () => {
    beforeEach(() => {
      fakeMcpApi();
    });

    async function openAdd() {
      renderView();
      await screen.findByText('No MCP servers yet');
      await userEvent.click(screen.getAllByRole('button', { name: 'Add server' })[0]!);
      return screen.findByRole('dialog', { name: 'Add MCP server' });
    }

    it('registers a server and shows it in the list', async () => {
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Name'), 'docs');
      await userEvent.type(within(dialog).getByLabelText('Address'), 'https://mcp.example.com/mcp');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      expect(await screen.findByText('https://mcp.example.com/mcp')).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('refuses a name of another form before asking the API', async () => {
      const api = fakeMcpApi();
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Name'), 'My_Server');
      await userEvent.type(within(dialog).getByLabelText('Address'), 'https://a.example.com');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      expect(await within(dialog).findByText(/lower-case letter/)).toBeTruthy();
      expect(api.calls('POST')).toHaveLength(0);
    });

    it('shows a taken name next to the name', async () => {
      const api = fakeMcpApi();
      api.respondNext(
        'POST',
        409,
        problem(409, 'Conflict', [
          { path: 'name', message: 'A server with this name is already registered.' },
        ]),
      );
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Name'), 'docs');
      await userEvent.type(within(dialog).getByLabelText('Address'), 'https://a.example.com');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      expect(
        await within(dialog).findByText('A server with this name is already registered.'),
      ).toBeTruthy();
      expect(screen.getByRole('dialog', { name: 'Add MCP server' })).toBeTruthy();
    });

    it('shows the API reason for an address it refuses next to the address', async () => {
      const api = fakeMcpApi();
      api.respondNext(
        'POST',
        400,
        problem(400, 'Bad Request', [
          { path: 'url', message: 'The address must start with https://.' },
        ]),
      );
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Name'), 'docs');
      await userEvent.type(within(dialog).getByLabelText('Address'), 'http://a.example.com');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      expect(await within(dialog).findByText('The address must start with https://.')).toBeTruthy();
    });

    it('shows the limit as a message in the dialog', async () => {
      const api = fakeMcpApi();
      api.respondNext('POST', 409, {
        ...problem(409, 'Too many servers'),
        type: 'urn:agentic-studio:problem:mcp-server-limit',
        detail: 'At most 50 servers can be registered. Remove one first.',
      });
      const dialog = await openAdd();

      await userEvent.type(within(dialog).getByLabelText('Name'), 'docs');
      await userEvent.type(within(dialog).getByLabelText('Address'), 'https://a.example.com');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add server' }));

      expect(
        await within(dialog).findByText('At most 50 servers can be registered. Remove one first.'),
      ).toBeTruthy();
    });
  });

  describe('editing', () => {
    it('sends only what changed and clears the last check of a new address', async () => {
      const api = fakeMcpApi([server('docs', { lastCheck: passedCheck([]) })]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;
      expect(within(item).getByText('Connected')).toBeTruthy();

      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit MCP server' });
      const address = within(dialog).getByLabelText('Address');
      expect((address as HTMLInputElement).value).toBe('https://docs.example.com/mcp');
      await userEvent.clear(address);
      await userEvent.type(address, 'https://other.example.com/mcp');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')[0]?.body).toEqual({ url: 'https://other.example.com/mcp' });
      expect(await screen.findByText('Not checked yet.')).toBeTruthy();
    });

    it('renames a server', async () => {
      const api = fakeMcpApi([server('docs')]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit MCP server' });
      const name = within(dialog).getByLabelText('Name');
      await userEvent.clear(name);
      await userEvent.type(name, 'manuals');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('manuals')).toBeTruthy();
      expect(api.calls('PATCH')[0]?.body).toEqual({ name: 'manuals' });
    });

    it('closes without a request when nothing changed', async () => {
      const api = fakeMcpApi([server('docs')]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Edit docs' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit MCP server' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('PATCH')).toHaveLength(0);
    });
  });

  describe('removing', () => {
    it('asks first, and keeps the server when the operator cancels', async () => {
      const api = fakeMcpApi([server('docs')]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Remove docs' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      expect(within(dialog).getByText('https://docs.example.com/mcp')).toBeTruthy();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.calls('DELETE')).toHaveLength(0);
      expect(screen.getByText('docs')).toBeTruthy();
    });

    it('removes the server once the operator confirms', async () => {
      const api = fakeMcpApi([server('docs')]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Remove docs' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Remove server' }));

      expect(await screen.findByText('No MCP servers yet')).toBeTruthy();
      expect(api.calls('DELETE')).toHaveLength(1);
    });

    it('says so and moves focus on when the removed row goes from the page', async () => {
      fakeMcpApi([server('docs'), server('wiki', {}, 2)]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Remove docs' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Remove server' }));

      expect(await screen.findByText('Server removed')).toBeTruthy();
      await waitFor(() => expect(screen.queryByText('docs')).toBeNull());
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });

    it('says why when the server could not be removed', async () => {
      const api = fakeMcpApi([server('docs')]);
      api.respondNext('DELETE', 500, problem(500, 'Internal Server Error'));
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Remove docs' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Remove server' }));

      expect(await within(dialog).findByText('Internal Server Error (test)')).toBeTruthy();
    });
  });

  describe('checking the connection', () => {
    it('shows that the server is checking, then the tools it listed', async () => {
      const api = fakeMcpApi([server('docs')]);
      let finish: (check: ReturnType<typeof passedCheck>) => void = () => undefined;
      api.answerChecks(() => new Promise((resolve) => (finish = resolve)));
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Check connection of docs' }));

      expect(await within(item).findByText('Checking the connection…')).toBeTruthy();
      expect(
        (
          within(item).getByRole('button', {
            name: 'Check connection of docs',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      finish(passedCheck([{ name: 'search', description: 'Looks things up' }]));
      expect(await within(item).findByText('Connected')).toBeTruthy();
      expect(within(item).getByText('1 tool')).toBeTruthy();
    });

    it('shows the reason when the check failed', async () => {
      const api = fakeMcpApi([server('docs')]);
      api.answerChecks(() => Promise.resolve(failedCheck('The check timed out after 10 s.')));
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Check connection of docs' }));

      expect(await within(item).findByText('Failed')).toBeTruthy();
      expect(within(item).getByText('The check timed out after 10 s.')).toBeTruthy();
    });

    it('says when the check itself could not run', async () => {
      const api = fakeMcpApi([server('docs')]);
      api.respondNext('POST', 404, problem(404, 'Server not found'));
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(within(item).getByRole('button', { name: 'Check connection of docs' }));

      expect(await within(item).findByText('Server not found (test)')).toBeTruthy();
    });
  });

  describe('keyboard', () => {
    /** Presses Tab until the focused element has this accessible name. */
    async function tabTo(name: string) {
      for (let step = 0; step < 30; step += 1) {
        await userEvent.tab();
        const focused = document.activeElement;
        if (focused?.getAttribute('aria-label') === name || focused?.textContent === name) return;
      }
      throw new Error(`Tab never reached ${name}`);
    }

    it('adds, checks, edits and removes a server with the keyboard, focus coming back', async () => {
      const api = fakeMcpApi([server('docs')]);
      api.answerChecks(() => Promise.resolve(passedCheck([])));
      renderView();
      await list();

      await tabTo('Add server');
      const addButton = document.activeElement;
      await userEvent.keyboard('{Enter}');
      const add = await screen.findByRole('dialog', { name: 'Add MCP server' });
      expect(add.contains(document.activeElement)).toBe(true);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(addButton));

      await userEvent.keyboard('{Enter}');
      await screen.findByRole('dialog', { name: 'Add MCP server' });
      await userEvent.keyboard('wiki');
      await userEvent.tab();
      await userEvent.keyboard('https://wiki.example.com/mcp{Enter}');
      expect(await screen.findByText('https://wiki.example.com/mcp')).toBeTruthy();
      await waitFor(() => expect(document.activeElement).toBe(addButton));

      await tabTo('Check connection of docs');
      await userEvent.keyboard('{Enter}');
      expect((await screen.findAllByText('Connected')).length).toBeGreaterThan(0);

      await tabTo('Edit docs');
      const editButton = document.activeElement;
      await userEvent.keyboard('{Enter}');
      await screen.findByRole('dialog', { name: 'Edit MCP server' });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(editButton));

      await tabTo('Remove docs');
      const removeButton = document.activeElement;
      await userEvent.keyboard('{Enter}');
      await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(removeButton));
      expect(api.calls('DELETE')).toHaveLength(0);

      await userEvent.keyboard('{Enter}');
      await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await tabTo('Remove server');
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(api.calls('DELETE')).toHaveLength(1));
      await waitFor(() => expect(screen.queryByText('https://docs.example.com/mcp')).toBeNull());
      // Focus moves to the next row's control, which stays.
      await waitFor(() =>
        expect(document.activeElement?.getAttribute('aria-label')).toBe('Check connection of wiki'),
      );
    });

    it('focuses the new row after the first add, and the Add button after the last removal', async () => {
      fakeMcpApi();
      renderView();
      await screen.findByText('No MCP servers yet');

      await tabTo('Add server');
      await userEvent.keyboard('{Enter}');
      await screen.findByRole('dialog', { name: 'Add MCP server' });
      await userEvent.keyboard('docs');
      await userEvent.tab();
      await userEvent.keyboard('https://docs.example.com/mcp{Enter}');
      await waitFor(() =>
        expect(document.activeElement?.getAttribute('aria-label')).toBe('Check connection of docs'),
      );

      await tabTo('Remove docs');
      await userEvent.keyboard('{Enter}');
      await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await tabTo('Remove server');
      await userEvent.keyboard('{Enter}');
      await screen.findByText('No MCP servers yet');
      await waitFor(() => expect(document.activeElement?.textContent).toBe('Add server'));
    });
  });

  describe('accessibility', () => {
    it('has no axe violations with a passed and a failed check', async () => {
      fakeMcpApi([
        server('docs', { lastCheck: passedCheck([{ name: 'search', description: 'Looks up' }]) }),
        server('wiki', { lastCheck: failedCheck('The connection was refused.') }, 2),
        server('new', {}, 3),
      ]);
      renderView();
      await list();
      await userEvent.click(screen.getByText('1 tool'));

      await expect(document.body).toHaveNoAxeViolations();
    });

    it('has no axe violations in the add dialog and the remove dialog', async () => {
      fakeMcpApi([server('docs')]);
      renderView();
      const item = within(await list()).getAllByRole('listitem')[0]!;

      await userEvent.click(screen.getAllByRole('button', { name: 'Add server' })[0]!);
      await screen.findByRole('dialog', { name: 'Add MCP server' });
      await expect(document.body).toHaveNoAxeViolations();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      await userEvent.click(within(item).getByRole('button', { name: 'Remove docs' }));
      await screen.findByRole('alertdialog', { name: 'Remove MCP server' });
      await expect(document.body).toHaveNoAxeViolations();
    });
  });
});
