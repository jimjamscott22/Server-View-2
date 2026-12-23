import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from './App';
import type { ProcessListResponse } from './types';

const processes: ProcessListResponse = {
  processes: [
    {
      pid: 101,
      name: 'node',
      command: 'node /work/shop/node_modules/.bin/vite --port 5173',
      cwd: '/work/shop',
      ports: [5173],
      cpu_usage: 1.2,
      memory_mb: 128.4,
      uptime_seconds: 65,
      status: 'running',
      started_at: 1700000000.25,
    },
    {
      pid: 202,
      name: 'python',
      command: 'python -m uvicorn app.main:app',
      cwd: '/work/api',
      ports: [8000],
      cpu_usage: 0.5,
      memory_mb: 84.2,
      uptime_seconds: 5,
      status: 'sleeping',
      started_at: 1700000060.5,
    },
    {
      pid: 303,
      name: 'postgres',
      command: '/usr/lib/postgresql/16/bin/postgres -D /data',
      cwd: '/data',
      ports: [5432],
      cpu_usage: 0.1,
      memory_mb: 30.5,
      uptime_seconds: 600,
      status: 'sleeping',
      started_at: 1700000200,
      category: 'database',
    },
    {
      pid: 404,
      name: 'docker-proxy',
      command: '/usr/bin/docker-proxy -proto tcp -host-port 8080',
      cwd: null,
      ports: [8080],
      cpu_usage: 0,
      memory_mb: 4.1,
      uptime_seconds: 120,
      status: 'sleeping',
      started_at: 1700000100,
      category: 'docker',
    },
  ],
  summary: { process_count: 4, total_memory_mb: 247.2, active_ports: [5173, 5432, 8000, 8080] },
};

type Route = (url: string, init?: RequestInit) => unknown | Promise<unknown>;

function stubApi(overrides: Record<string, Route> = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    for (const [prefix, route] of Object.entries(overrides)) {
      if (url.startsWith(prefix)) {
        const value = await route(url, init);
        if (value instanceof Error) {
          return { ok: false, statusText: 'Error', json: async () => ({ detail: value.message }) } as Response;
        }
        return { ok: true, json: async () => value } as Response;
      }
    }
    if (url.startsWith('/api/history/events')) return { ok: true, json: async () => ({ events: [] }) } as Response;
    if (url.startsWith('/api/history/trends')) return { ok: true, json: async () => ({ minutes: 30, trends: [] }) } as Response;
    return { ok: true, json: async () => structuredClone(processes) } as Response;
  });
  return calls;
}

class SilentWebSocket {
  static OPEN = 1;
  readyState = 3;
  onopen = null;
  onmessage = null;
  onerror = null;
  onclose = null;
  constructor(_url: string) {}
  close() {}
  send() {}
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', SilentWebSocket);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Rules that need real layout or paint (jsdom has none) are covered elsewhere: see themeContrast.test.ts. */
async function violationsIn(container: HTMLElement): Promise<string[]> {
  const results = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    rules: { 'color-contrast': { enabled: false }, 'target-size': { enabled: false } },
  });
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`);
}

/** The table row of the process whose command matches. (Names like "node" also appear in the port bay.) */
function rowFor(command: RegExp): HTMLElement {
  return screen.getByText(command).closest('tr') as HTMLElement;
}

async function renderLoaded() {
  stubApi();
  const view = render(<App />);
  await screen.findByText(/postgres -D/);
  return view;
}

describe('automated checks (axe, WCAG 2.2 AA + best practice)', () => {
  test('the grouped table has no violations', async () => {
    const { container } = await renderLoaded();

    expect(await violationsIn(container)).toEqual([]);
  });

  test('project cards and the port map have no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderLoaded();

    await user.click(screen.getByRole('tab', { name: 'Project cards' }));
    expect(await violationsIn(container)).toEqual([]);

    await user.click(screen.getByRole('tab', { name: 'Port map' }));
    expect(await violationsIn(container)).toEqual([]);
  });

  test('the stop dialogs and the alert settings have no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderLoaded();

    await user.click(screen.getByRole('button', { name: 'Alert settings' }));
    expect(await violationsIn(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Alert settings' }));

    await user.click(within(rowFor(/vite --port 5173/)).getByRole('button', { name: 'Stop' }));
    expect(await violationsIn(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('checkbox', { name: 'Select all shown processes' }));
    await user.click(screen.getByRole('button', { name: 'Stop selected' }));
    expect(await violationsIn(container)).toEqual([]);
  });

  test('error and empty states have no violations', async () => {
    stubApi({ '/api/processes': () => new Error('Backend unavailable') });
    const { container } = render(<App />);
    await screen.findByText('Error: Backend unavailable');

    expect(await violationsIn(container)).toEqual([]);
  });
});

describe('landmarks and names', () => {
  test('a skip link is the first thing in the page and leads to the process list', async () => {
    const { container } = await renderLoaded();

    const first = container.querySelector('a, button, input, select');
    expect(first).toHaveTextContent('Skip to processes');
    expect(first).toHaveAttribute('href', '#workspace');
    // The target can take focus, so following the link moves keyboard focus there.
    const target = document.getElementById('workspace') as HTMLElement;
    expect(target).toHaveAttribute('tabindex', '-1');
    target.focus();
    expect(target).toHaveFocus();
  });

  test('navigation link names contain the words and counts shown beside them', async () => {
    await renderLoaded();
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });

    // "Label in name": someone using speech input can say what they see.
    for (const link of within(nav).getAllByRole('link')) {
      const visible = (link.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
      expect(link.getAttribute('aria-label')?.toLowerCase()).toContain(visible);
    }
    expect(within(nav).getByRole('link', { name: 'Processes 4' })).toBeInTheDocument();
  });

  test('port bay buttons are named by what they show', async () => {
    await renderLoaded();
    const bay = screen.getByRole('region', { name: 'Common development ports' });

    expect(within(bay).getByRole('button', { name: /^TCP 5173 Vite node work\w* · PID 101$|^TCP 5173 .*node.*PID 101$/i })).toBeInTheDocument();
  });

  test('every Stop button says which process it stops', async () => {
    await renderLoaded();

    const buttons = screen.getAllByRole('button', { name: 'Stop' });
    expect(buttons.length).toBeGreaterThan(1);
    const descriptions = buttons.map((button) =>
      (button.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' '),
    );
    expect(descriptions).toContain('node PID 101');
    expect(descriptions).toContain('postgres PID 303');
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  test('the table carries explicit roles, so the phone layout does not flatten it', async () => {
    await renderLoaded();

    // Below 760px the CSS makes these elements display:block, and some browsers then drop the
    // implicit table roles. Explicit roles survive that. (jsdom keeps implicit ones, so check the attributes.)
    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('role', 'table');
    expect(table.querySelector('thead')).toHaveAttribute('role', 'rowgroup');
    expect(table.querySelector('tbody')).toHaveAttribute('role', 'rowgroup');
    expect(table.querySelector('tr')).toHaveAttribute('role', 'row');
    expect([...table.querySelectorAll('tr')].every((row) => row.getAttribute('role') === 'row')).toBe(true);
    expect([...table.querySelectorAll('th')].every((header) => header.getAttribute('role') === 'columnheader')).toBe(true);
    expect([...table.querySelectorAll('td')].every((cell) => cell.getAttribute('role') === 'cell')).toBe(true);
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent?.trim())).toEqual([
      '',
      'Process',
      'Ports',
      'CPU',
      'Memory',
      'Uptime',
      'Status',
      'Actions',
    ]);
  });

  test('the dialogs are described by their explanation', async () => {
    const user = userEvent.setup();
    await renderLoaded();

    await user.click(within(rowFor(/vite --port 5173/)).getByRole('button', { name: 'Stop' }));

    expect(screen.getByRole('dialog', { name: 'Stop process?' })).toHaveAccessibleDescription(/terminate request/);
  });
});

describe('view tabs follow the ARIA tabs pattern', () => {
  test('one tab stop, arrow keys, Home and End, and a labelled panel', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const tabs = screen.getAllByRole('tab');

    // Only the selected tab is reachable with Tab.
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAccessibleName('Grouped table');
    for (const tab of tabs) {
      expect(tab).toHaveAttribute('aria-controls', panel.id);
    }

    tabs[0].focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Project cards' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Project cards' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Project cards');
    expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);

    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Port map' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Grouped table' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Port map' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Grouped table' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Grouped table' })).toHaveAttribute('aria-selected', 'true');
  });

  test('keys that are not part of the pattern are left alone', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    screen.getByRole('tab', { name: 'Grouped table' }).focus();

    await user.keyboard('{ArrowDown}a');

    expect(screen.getByRole('tab', { name: 'Grouped table' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('announcements', () => {
  test('a stop is announced, since the row simply disappears', async () => {
    const user = userEvent.setup();
    stubApi({ '/api/processes/101/kill': () => ({ pid: 101, signal: 'terminate', status: 'requested', message: 'sent' }) });
    render(<App />);
    await screen.findByText(/postgres -D/);

    await user.click(within(rowFor(/vite --port 5173/)).getByRole('button', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Stop process' }));

    await waitFor(() => expect(screen.getByText('Stop requested for node, PID 101.')).toBeInTheDocument());
    const live = screen.getByText('Stop requested for node, PID 101.');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveClass('visually-hidden');
  });

  test('a failed stop is announced and shown as an alert', async () => {
    const user = userEvent.setup();
    stubApi({ '/api/processes/101/kill': () => new Error('Process 101 belongs to another user.') });
    render(<App />);
    await screen.findByText(/postgres -D/);

    await user.click(within(rowFor(/vite --port 5173/)).getByRole('button', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Stop process' }));

    await waitFor(() => expect(screen.getByText(/Couldn't stop node, PID 101: Process 101 belongs to another user\./)).toBeInTheDocument());
    expect(screen.getAllByRole('alert').some((alert) => /belongs to another user/.test(alert.textContent ?? ''))).toBe(true);
  });

  test('a bulk stop announces how many were stopped', async () => {
    const user = userEvent.setup();
    stubApi({
      '/api/processes/stop': () => ({
        results: [
          { pid: 101, status: 'requested', http_status: 200, message: 'ok' },
          { pid: 202, status: 'failed', http_status: 403, message: 'nope' },
        ],
      }),
    });
    render(<App />);
    await screen.findByText(/postgres -D/);

    await user.click(screen.getByRole('checkbox', { name: 'Select node (PID 101)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select python (PID 202)' }));
    await user.click(screen.getByRole('button', { name: 'Stop selected' }));
    await user.click(screen.getByRole('button', { name: 'Stop 2 processes' }));

    await waitFor(() => expect(screen.getByText('Stop requested for 1 of 2 processes. 1 could not be stopped.')).toBeInTheDocument());
  });

  test('load errors, loading and the result count are exposed as live regions', async () => {
    stubApi({ '/api/processes': () => new Error('Backend unavailable') });
    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Error: Backend unavailable');
    // The "Showing x of y" count is announced as the filter changes.
    expect(screen.getByText(/SHOWING 0 OF 0/)).toHaveAttribute('role', 'status');
  });
});

describe('current section in the navigation', () => {
  /** jsdom has no layout, so say where each section is, relative to the top of the window. */
  function placeSections(tops: Record<string, number>) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = tops[this.id] ?? 0;
      return { top, bottom: top + 400, left: 0, right: 100, width: 100, height: 400, x: 0, y: top, toJSON: () => ({}) };
    });
  }
  const currentLinks = () => screen.getAllByRole('link').filter((link) => link.hasAttribute('aria-current'));

  test('starts on Overview and says "location", not "page"', async () => {
    placeSections({ overview: 0, 'dev-ports': 320, workspace: 540, activity: 1500 });
    await renderLoaded();

    expect(currentLinks()).toHaveLength(1);
    expect(currentLinks()[0]).toHaveAttribute('aria-current', 'location');
    expect(currentLinks()[0]).toHaveAccessibleName('Overview');
  });

  test('follows the section being read as the page scrolls', async () => {
    placeSections({ overview: 0, 'dev-ports': 320, workspace: 540, activity: 1500 });
    await renderLoaded();

    placeSections({ overview: -900, 'dev-ports': -450, workspace: 120, activity: 900 });
    act(() => {
      fireEvent.scroll(window);
    });

    await waitFor(() => expect(currentLinks().map((link) => link.getAttribute('aria-label'))).toEqual(['Processes 4']));
  });
});
