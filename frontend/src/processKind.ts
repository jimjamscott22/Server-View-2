import type { ProcessInfo } from './types';

/**
 * What a process is, in terms a person scanning the table cares about.
 * `service` is the catch-all for a server whose purpose we can't tell.
 */
export type ProcessKind = 'frontend' | 'service' | 'database' | 'docker' | 'tool';

export interface ProcessKindInfo {
  kind: ProcessKind;
  /** Short name shown beside the icon: a framework ("Vite"), a runtime ("Python"), or the category. */
  label: string;
}

// Names are matched against command-line tokens after stripping the folder, the
// extension and quotes, so `C:\app\node_modules\.bin\vite.cmd` and `vite` both read "vite".
// These are Maps, not objects: tokens come from arbitrary command lines, and `tools["__proto__"]`
// or `tools["constructor"]` on an object returns something inherited, not "no match".
const FRONTEND_TOOLS = new Map<string, string>([
  ['vite', 'Vite'],
  ['next', 'Next.js'],
  ['next-server', 'Next.js'],
  ['nuxt', 'Nuxt'],
  ['nuxi', 'Nuxt'],
  ['astro', 'Astro'],
  ['remix', 'Remix'],
  ['webpack', 'webpack'],
  ['webpack-dev-server', 'webpack'],
  ['parcel', 'Parcel'],
  ['gatsby', 'Gatsby'],
  ['react-scripts', 'Create React App'],
  ['vue-cli-service', 'Vue CLI'],
  ['svelte-kit', 'SvelteKit'],
  ['ng', 'Angular'],
  ['storybook', 'Storybook'],
  ['start-storybook', 'Storybook'],
]);

const SERVICE_FRAMEWORKS = new Map<string, string>([
  ['uvicorn', 'Uvicorn'],
  ['fastapi', 'FastAPI'],
  ['gunicorn', 'Gunicorn'],
  ['hypercorn', 'Hypercorn'],
  ['daphne', 'Daphne'],
  ['flask', 'Flask'],
  ['manage', 'Django'],
  ['django-admin', 'Django'],
  ['rails', 'Rails'],
  ['puma', 'Puma'],
  ['rackup', 'Rack'],
  ['artisan', 'Laravel'],
]);

// Programs that watch files and restart or rebuild something else.
const WATCH_TOOLS = new Map<string, string>([
  ['nodemon', 'nodemon'],
  ['air', 'Air'],
  ['fresh', 'Fresh'],
  ['ts-node-dev', 'ts-node-dev'],
]);

const PACKAGE_MANAGERS = new Set(['npm', 'npx', 'pnpm', 'yarn', 'bun']);

const DATABASE_LABEL = 'Database';
const DOCKER_LABEL = 'Docker';

/** The program a token names: no folder, no quotes, no `.exe`/`.js`/`.py`-style extension, lower case. */
function programName(token: string): string {
  const base = token.replace(/["']/g, '').split(/[\\/]/).pop() ?? '';
  return base.toLowerCase().replace(/\.(exe|cmd|bat|com|js|mjs|cjs|ts|py)$/, '');
}

function runtimeKind(name: string): ProcessKindInfo | null {
  const program = programName(name);
  if (/^python(w)?(\d+(\.\d+)*t?)?$/.test(program)) return { kind: 'service', label: 'Python' };
  switch (program) {
    case 'node':
    case 'nodejs':
      return { kind: 'service', label: 'Node.js' };
    case 'deno':
      return { kind: 'service', label: 'Deno' };
    case 'java':
    case 'javaw':
      return { kind: 'service', label: 'Java' };
    case 'ruby':
      return { kind: 'service', label: 'Ruby' };
    case 'php':
      return { kind: 'service', label: 'PHP' };
    case 'go':
      return { kind: 'service', label: 'Go' };
    case 'cargo':
      return { kind: 'service', label: 'Rust' };
    default:
      return null;
  }
}

/**
 * Work out what kind of process this is from its category, command line and name.
 *
 * Specific frameworks win over wrappers: `npx vite` is a Vite dev server, not an
 * "npx" tool, and `python -m uvicorn app:app` is Uvicorn, not Python.
 */
export function describeProcess(process: Pick<ProcessInfo, 'name' | 'command' | 'category'>): ProcessKindInfo {
  if (process.category === 'docker') return { kind: 'docker', label: DOCKER_LABEL };
  if (process.category === 'database') return { kind: 'database', label: DATABASE_LABEL };

  // The process name counts too: when the OS hides the command line, it may be all there is
  // ("next-server (v14.2.3)", "uvicorn"). Process titles can carry a trailing "(version)".
  const nameToken = programName((process.name ?? '').split(/\s+/)[0] ?? '');
  const commandTokens = (process.command ?? '').split(/\s+/).filter(Boolean).map(programName);
  const tokens = [nameToken, ...commandTokens];

  for (const token of tokens) {
    const frontend = FRONTEND_TOOLS.get(token);
    if (frontend) return { kind: 'frontend', label: frontend };
    const service = SERVICE_FRAMEWORKS.get(token);
    if (service) return { kind: 'service', label: service };
  }
  // Names like "air" and "fresh" are ordinary words, so only count them as the program being run
  // (`air`, `npx nodemon`), never as a later argument (`--env fresh`).
  for (const token of [nameToken, ...commandTokens.slice(0, 2)]) {
    const watcher = WATCH_TOOLS.get(token);
    if (watcher) return { kind: 'tool', label: watcher };
  }
  for (const token of tokens) {
    if (PACKAGE_MANAGERS.has(token)) return { kind: 'tool', label: token };
  }

  return runtimeKind(process.name) ?? { kind: 'service', label: 'Service' };
}
