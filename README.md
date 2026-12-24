# Server-View-2
A lightweight dashboard to monitor and manage local development servers (Vite, Next.js, FastAPI, uvicorn, etc.) in real time.

## MVP Stack

- `backend/`: FastAPI local agent using `psutil` for process, port, and resource discovery.
- `frontend/`: React + TypeScript + Vite dashboard.

The backend is designed for local use and should be bound to `127.0.0.1`. The dashboard gets live updates over a WebSocket (falling back to polling every 2 seconds) and requests process termination only when you confirm Stop (SIGTERM on Unix; TerminateProcess on Windows).

## Prerequisites

- Python 3.11+
- [uv](https://docs.astral.sh/uv/) (Python package manager)
- Node.js 18+ (for the frontend)

On Windows 11, install these and ensure `uv`, `python`, and `npm` are on your `PATH` before using `start.bat`.

### Platform differences

Server-View runs on Linux, macOS and Windows. CI tests all three, including a live test that starts a real server, finds it, and stops it. Some operating systems hide details from a normal user, and the agent works around that:

- **macOS:** The system-wide list of listening ports needs root. Without it, the agent asks each process for its own ports instead. This works for your own processes, but other users' ports aren't shown.
- **Windows:** The details of processes running as Administrator (or as another user) can't be read by a non-elevated agent. If you start a dev server from an Administrator terminal, start Server-View from one too. When Windows hides a process's working folder, the agent works out the project folder from its command line, for example `C:\shop\node_modules\...` → `C:\shop`. The table labels such folders "from command line".
- **All platforms:** When either of these happens, the dashboard shows a short note above the process list.

## Quick Start

Once dependencies are installed (see below), start Server-View with a single script:

- **Linux/macOS:** `./start.sh`
- **Windows:** double-click `start.bat` (or run it from cmd/PowerShell)

Both scripts build the frontend (`npm run build`, installing dependencies first if `frontend/node_modules` is missing), then start the FastAPI backend, which serves the built dashboard and the API together on `http://127.0.0.1:8008`, and open it in your default browser.

Other modes:

- Tray mode (backend in the system tray, dashboard on `8008`): `./start.sh --tray` or `start.bat --tray`.
- Dev mode (backend with `--reload` on `8008` plus the Vite dev server with hot reload on `5178`): `./start.sh --dev` or `start.bat --dev`.

The backend serves `frontend/dist` whenever it exists. Set `SERVER_VIEW_FRONTEND_DIST` to serve a build from somewhere else.

## Development

Install dependencies:

```bash
cd backend && uv sync
cd ../frontend && npm install
```

On Windows (PowerShell or cmd):

```bat
cd backend && uv sync
cd ..\frontend && npm install
```

Run the backend:

```bash
cd backend && uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8008
```

Run the frontend:

```bash
cd frontend && npm run dev
```

The frontend dev server runs on port `5178` and proxies `/api` requests to `http://127.0.0.1:8008`.

These non-default ports (8008 for uvicorn, 5178 for Vite) are used to avoid clashing with other FastAPI/Vite/Next.js apps running locally.

## Verification

```bash
cd backend && uv run pytest
cd frontend && npm test
cd frontend && npm run build
```

## API

- `GET /api/health`
- `GET /api/processes` (each process includes `started_at`, its start time in epoch seconds, and `category`: `app`, `database` or `docker`)
- `POST /api/processes/{pid}/kill` with body `{"started_at": <number>}`
- `POST /api/processes/stop` with body `{"targets": [{"pid": <number>, "started_at": <number>}, ...]}` (1 to 25 processes). Returns one result per process: `status` is `requested` or `failed`, with `http_status` and `message`. Each process gets the same checks and its own audit-log line as a single stop. The whole request counts once toward the rate limit.
- `GET /api/history/events?limit=50`: recent process starts and stops, newest first (up to 500)
- `GET /api/history/samples?pid=<pid>&started_at=<number>&minutes=60`: CPU and memory samples for one process (one every 30 seconds)
- `GET /api/history/trends?minutes=30`: recent samples for every process at once (up to 120 minutes), which the dashboard uses for its sparklines
- `WS /ws/processes` (pushes the process list every 2 seconds)

REST, WebSocket and the history recorder share one scan of the machine: a scan less than a second old is reused rather than repeated. Repeat scans also skip processes already known not to be dev servers.

### Process history

The agent keeps a small SQLite database of when dev servers started and stopped, plus a CPU and memory sample for each one every 30 seconds. The dashboard shows it under **Recent activity**. It records while the agent runs, even with no dashboard open, and deletes rows older than 7 days. Locations:

- Linux: `~/.local/state/server-view/history.db` (or under `$XDG_STATE_HOME`)
- macOS: `~/Library/Application Support/Server-View/history.db`
- Windows: `%LOCALAPPDATA%\Server-View\history.db`
- Set `SERVER_VIEW_HISTORY_DB` to use another path. If the database can't be opened, the agent logs a warning and the history endpoints return `503`. Everything else keeps working.

### Sparklines

The CPU and Memory columns show a small trend line for each process, covering up to the last 30 minutes. Older points come from the history database. Points since the dashboard opened come from its live updates every 2 seconds, so a line fills in right away. Hover a line to read the value at any point; screen readers get a summary (low, high, now). The end dot turns amber while the process is over an alert limit. Sparklines are hidden on narrow screens, where the numbers alone fit better.

### Appearance

- **Theme:** the dropdown in the header offers **System** (the default), Midnight, Orchid, Forest, Daylight and Sand. System follows your operating system's light or dark setting, switches live when it changes, and uses Midnight or Daylight. The choice is saved in the browser and applied before the page first paints, so a light theme never flashes dark.
- **Accent color:** click the round dot at the left of the theme dropdown to pick your own accent. If your color would be hard to read on the theme's surfaces, it is lightened or darkened until it passes WCAG AA contrast (4.5:1), and the header says "Adjusted for contrast". The same color is checked again when you change theme. Choose **Reset accent color** at the bottom of the dropdown to go back to the theme's own.
- **Process icons:** every process shows what it is, as an icon plus a text label: a globe for a frontend dev server (Vite, Next.js, webpack, Angular, ...), a server for a service (Uvicorn, FastAPI, Django, Flask, Rails, or just the runtime: Node.js, Python, Java, Go, ...), a cylinder for a database, a container for Docker, and a terminal for tools such as npm or nodemon. Shape carries the meaning, not color. The project cards use the same icons.
- The logo is the browser tab icon and the mark in the sidebar.

### Accessibility

The dashboard aims for WCAG 2.2 level AA.

- **Keyboard:** a **Skip to processes** link is the first Tab stop. The view switcher (Grouped table, Project cards, Port map) is one tab stop: use the arrow keys, Home and End to move between views. Every control has a visible focus ring, and the stop dialogs trap focus, close with Escape, and return focus to the button that opened them.
- **Screen readers:**
  - Each Stop button is described by its process ("python3 PID 641"). Links and port buttons are named by the words they show.
  - The table keeps its table roles on phones. The navigation marks the section you are reading as the current location.
  - Errors and loading states are announced, along with the "Showing x of y" count and the result of every stop, including bulk stops.
  - Each sparkline reads as "CPU over the last 10 minutes: low, high, now".
- **Color and contrast:** every theme's text, accent and status colors reach 4.5:1 on every surface, and form control outlines reach 3:1. A custom accent that wouldn't read is corrected automatically (see Appearance). Nothing relies on color alone: kinds, statuses and alerts have text or an icon shape too.
- **Other settings:** animation stops with "reduce motion". In Windows High Contrast (forced colors) the selected view, the current section and the focus rings are drawn in system colors. The page reflows at 320 px and at 200% zoom without sideways scrolling.

Known gaps:
- It has been checked with axe-core, keyboard walk-throughs and screenshots, but **not yet with a real screen reader** (NVDA, JAWS or VoiceOver).
- Some secondary labels are small (about 7 to 9 px at the default size). They scale with the browser's text size and zoom, but they are small.
- The exact value under a sparkline's hover tooltip isn't reachable by keyboard. Its low, high and current values are in the accessible name.

### Resource alerts

The dashboard flags a process that stays over a CPU or memory limit (default: 80% CPU or 1024 MB for 6 seconds). The alert appears in a banner and highlights the row. Change the limits, or turn alerts off, under **Alert settings**. Settings are saved in that browser.

### Local-only safety checks

- The agent only answers requests whose `Host` is `127.0.0.1` or `localhost`. This blocks DNS-rebinding pages.
- Stop requests and `/ws/processes` must carry the dashboard's `Origin` (`http://127.0.0.1:8008` / `http://localhost:8008` for the built dashboard, or `http://127.0.0.1:5178` / `http://localhost:5178` for the Vite dev server). Other websites can't stop processes or read the process list. For a manual stop with `curl`, add `-H "Origin: http://127.0.0.1:5178"`.
- A stop only goes through if the PID still has the `started_at` the dashboard showed (otherwise `409`, because the OS reused the PID) and is a process the dashboard lists (otherwise `403`).
- Docker port owners (`docker-proxy`, the Docker Desktop backend, `rootlesskit`) are listed but can't be stopped (`403`): stopping one drops the port mapping and leaves the container running. Use `docker stop` instead.
- The agent only stops processes owned by the account it runs as (otherwise `403`). Starting it as root or Administrator does not let it stop other users' servers. If you run the agent under `sudo`, it can no longer stop your own servers, so start it as yourself.
- The agent accepts at most 10 stop requests per 10 seconds. Anything over that gets `429` with a `Retry-After` header.
- Every stop request is written to an audit log, one JSON object per line: what was asked, from which `Origin`, the process name, command and folder, and the result (stopped, refused and why, or rate limited). The log rotates at 1 MB and keeps 3 old files. Locations:
  - Linux: `~/.local/state/server-view/audit.log` (or under `$XDG_STATE_HOME`)
  - macOS: `~/Library/Logs/Server-View/audit.log`
  - Windows: `%LOCALAPPDATA%\Server-View\Logs\audit.log`
  - Set `SERVER_VIEW_AUDIT_LOG` to use another path. If the file can't be written, stops still work and the agent logs a warning.
