import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toast } from '@/shared/ui/sonner';
import { ProjectMcpServersCard } from '../features/project-mcp-servers/project-mcp-servers-card';
import { fakeMcpApi, PROJECT_ID, problem, server } from './fake-mcp-api';

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProjectMcpServersCard projectId={PROJECT_ID} />
      <Toaster />
    </QueryClientProvider>,
  );
}

const card = () => screen.findByRole('region', { name: 'MCP servers' });
const box = (name: string) => screen.findByRole('checkbox', { name: new RegExp(`^${name}\\b`) });

afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
});

describe('the MCP servers of a project', () => {
  it('lists every registered server with its address and a switch, on for the ones switched on', async () => {
    fakeMcpApi([server('docs', {}, 1), server('wiki', {}, 2)], [server('docs', {}, 1).id]);
    renderCard();

    const region = await card();
    expect(await within(region).findByText('https://docs.example.com/mcp')).toBeTruthy();
    expect(within(region).getByText('https://wiki.example.com/mcp')).toBeTruthy();
    expect(((await box('docs')) as HTMLInputElement).checked).toBe(true);
    expect(((await box('wiki')) as HTMLInputElement).checked).toBe(false);
    expect(
      (within(region).getByRole('button', { name: 'Save MCP servers' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('saves the whole set through the PUT and says so, and the button rests again', async () => {
    const docs = server('docs', {}, 1);
    const wiki = server('wiki', {}, 2);
    const api = fakeMcpApi([docs, wiki], [docs.id]);
    renderCard();

    await userEvent.click(await box('wiki'));
    await userEvent.click(await box('docs'));
    await userEvent.click(screen.getByRole('button', { name: 'Save MCP servers' }));

    expect(await screen.findByText('MCP servers saved')).toBeTruthy();
    expect(api.calls('PUT')).toEqual([
      {
        method: 'PUT',
        path: `/api/projects/${PROJECT_ID}/mcp-servers`,
        body: { serverIds: [wiki.id] },
      },
    ]);
    expect(api.switchedOn()).toEqual([wiki.id]);
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Save MCP servers' }) as HTMLButtonElement).disabled,
      ).toBe(true),
    );
    expect(((await box('wiki')) as HTMLInputElement).checked).toBe(true);
    expect(((await box('docs')) as HTMLInputElement).checked).toBe(false);
  });

  it('can switch everything off', async () => {
    const docs = server('docs', {}, 1);
    const api = fakeMcpApi([docs], [docs.id]);
    renderCard();

    await userEvent.click(await box('docs'));
    await userEvent.click(screen.getByRole('button', { name: 'Save MCP servers' }));

    await screen.findByText('MCP servers saved');
    expect(api.calls('PUT')[0]?.body).toEqual({ serverIds: [] });
  });

  it('keeps what was chosen and says why when the save is refused', async () => {
    const docs = server('docs', {}, 1);
    const api = fakeMcpApi([docs], []);
    api.respondNext('PUT', 422, {
      ...problem(422, 'Unknown servers'),
      type: 'urn:agentic-studio:problem:mcp-servers-unknown',
    });
    renderCard();

    await userEvent.click(await box('docs'));
    await userEvent.click(screen.getByRole('button', { name: 'Save MCP servers' }));

    expect(await screen.findByText('Unknown servers (test)')).toBeTruthy();
    expect(((await box('docs')) as HTMLInputElement).checked).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Save MCP servers' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('points to the MCP view when no server is registered', async () => {
    fakeMcpApi([]);
    renderCard();

    const region = await card();
    expect(await within(region).findByText(/No MCP servers are registered yet/)).toBeTruthy();
    const link = within(region).getByRole('link', { name: 'Add one in MCP servers' });
    expect(link.getAttribute('href')).toBe('/mcp');
    expect(within(region).queryByRole('checkbox')).toBeNull();
    expect(within(region).queryByRole('button', { name: 'Save MCP servers' })).toBeNull();
  });

  it('offers to try again when the servers cannot be read, and then lists them', async () => {
    const api = fakeMcpApi([server('docs')]);
    api.respondNext('GET', 500, problem(500, 'Internal Server Error'));
    renderCard();

    expect(await screen.findByText("Couldn't load the MCP servers.")).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await box('docs')).toBeTruthy();
  });

  it('shows a name and an address as plain text, never as markup or a link', async () => {
    fakeMcpApi([server('docs', { url: 'https://docs.example.com/<b>x</b>' })]);
    renderCard();

    const region = await card();
    const address = await within(region).findByText('https://docs.example.com/<b>x</b>');
    expect(address.querySelector('b')).toBeNull();
    expect(within(region).queryAllByRole('link')).toHaveLength(0);
  });

  it('is switched with the keyboard: Tab to a switch, Space to turn it, Enter in the form saves', async () => {
    const docs = server('docs', {}, 1);
    const api = fakeMcpApi([docs], []);
    renderCard();
    await box('docs');

    await userEvent.tab();
    expect(document.activeElement).toBe(await box('docs'));
    await userEvent.keyboard(' ');
    expect(((await box('docs')) as HTMLInputElement).checked).toBe(true);
    await userEvent.keyboard('{Enter}');

    await screen.findByText('MCP servers saved');
    expect(api.switchedOn()).toEqual([docs.id]);
  });

  it('has no axe violations, listed, with a change pending, and empty', async () => {
    fakeMcpApi([server('docs', {}, 1), server('wiki', {}, 2)], [server('docs', {}, 1).id]);
    const { container, unmount } = renderCard();
    await box('wiki');
    await expect(container).toHaveNoAxeViolations();

    await userEvent.click(await box('wiki'));
    await expect(container).toHaveNoAxeViolations();
    unmount();

    fakeMcpApi([]);
    const empty = renderCard();
    await screen.findByText(/No MCP servers are registered yet/);
    await expect(empty.container).toHaveNoAxeViolations();
  });
});
