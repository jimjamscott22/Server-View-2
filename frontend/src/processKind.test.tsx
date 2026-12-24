import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { KindBadge } from './components/KindBadge';
import { describeProcess } from './processKind';
import type { ProcessCategory } from './types';

function kindOf(name: string, command: string, category: ProcessCategory = 'app') {
  return describeProcess({ name, command, category });
}

describe('describeProcess', () => {
  test.each([
    ['node', 'node /work/shop/node_modules/.bin/vite --port 5173', 'frontend', 'Vite'],
    ['node', 'npx vite', 'frontend', 'Vite'],
    ['node', 'node /work/blog/node_modules/next/dist/bin/next dev', 'frontend', 'Next.js'],
    ['next-server (v14.2.3)', '', 'frontend', 'Next.js'] as const,
    ['node', 'node ./node_modules/webpack-dev-server/bin/webpack-dev-server.js', 'frontend', 'webpack'],
    ['node', 'node /work/app/node_modules/.bin/ng serve', 'frontend', 'Angular'],
    ['node.exe', '"C:\\Program Files\\nodejs\\node.exe" C:\\shop\\node_modules\\vite\\bin\\vite.js', 'frontend', 'Vite'],
    ['node.exe', 'C:\\shop\\node_modules\\.bin\\next.cmd dev', 'frontend', 'Next.js'],
  ] as const)('%s with %j is a %s dev server, "%s"', (name, command, kind, label) => {
    expect(kindOf(name, command)).toEqual({ kind, label });
  });

  test.each([
    ['python3', '/work/api/.venv/bin/python -m uvicorn app.main:app --reload', 'Uvicorn'],
    ['uvicorn', 'uvicorn app.main:app', 'Uvicorn'],
    ['python3.13', 'python3.13 -m fastapi dev main.py', 'FastAPI'],
    ['python3', 'python3 manage.py runserver', 'Django'],
    ['python3', 'python3 -m flask run', 'Flask'],
    ['python.exe', 'C:\\api\\.venv\\Scripts\\python.exe -m gunicorn app:app', 'Gunicorn'],
    ['ruby', 'ruby bin/rails server', 'Rails'],
    ['ruby', 'puma 6.4.0 (tcp://0.0.0.0:3000)', 'Puma'],
    ['php', 'php artisan serve', 'Laravel'],
  ])('%s with %j is a %s service', (name, command, label) => {
    expect(kindOf(name, command)).toEqual({ kind: 'service', label });
  });

  test('a framework beats the wrapper that launched it', () => {
    expect(kindOf('npm', 'npm exec vite')).toEqual({ kind: 'frontend', label: 'Vite' });
    expect(kindOf('python3', 'python3 -m uvicorn app:app')).toEqual({ kind: 'service', label: 'Uvicorn' });
  });

  test('package manager wrappers and watchers are tools', () => {
    expect(kindOf('node', 'npm run dev')).toEqual({ kind: 'tool', label: 'npm' });
    expect(kindOf('node', 'pnpm run start')).toEqual({ kind: 'tool', label: 'pnpm' });
    expect(kindOf('node', 'yarn dev')).toEqual({ kind: 'tool', label: 'yarn' });
    expect(kindOf('air', 'air -c .air.toml')).toEqual({ kind: 'tool', label: 'Air' });
    expect(kindOf('node', 'node /x/node_modules/.bin/nodemon server.js')).toEqual({ kind: 'tool', label: 'nodemon' });
  });

  test('"air" and "fresh" only count as the program being run, not as arguments', () => {
    expect(kindOf('node', 'node server.js --env fresh')).toEqual({ kind: 'service', label: 'Node.js' });
    expect(kindOf('node', 'node server.js air')).toEqual({ kind: 'service', label: 'Node.js' });
  });

  test('database and Docker processes keep their existing labels', () => {
    expect(kindOf('postgres', '/usr/lib/postgresql/16/bin/postgres -D /data', 'database')).toEqual({
      kind: 'database',
      label: 'Database',
    });
    expect(kindOf('docker-proxy', '/usr/bin/docker-proxy -proto tcp -host-port 8080', 'docker')).toEqual({
      kind: 'docker',
      label: 'Docker',
    });
  });

  test.each([
    ['node', 'node server.js', 'Node.js'],
    ['python3', 'python3 app.py', 'Python'],
    ['python3.13t', 'python3.13t app.py', 'Python'],
    ['Python', '/Library/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python app.py', 'Python'],
    ['java', 'java -jar app.jar', 'Java'],
    ['go', 'go run ./cmd/server', 'Go'],
    ['cargo', 'cargo run', 'Rust'],
    ['deno', 'deno run --allow-net main.ts', 'Deno'],
  ])('falls back to the runtime for %s %j', (name, command, label) => {
    expect(kindOf(name, command)).toEqual({ kind: 'service', label });
  });

  test('uses the process name when the command line is hidden', () => {
    expect(kindOf('node.exe', '')).toEqual({ kind: 'service', label: 'Node.js' });
    expect(kindOf('uvicorn', '')).toEqual({ kind: 'service', label: 'Uvicorn' });
    expect(kindOf('air.exe', '')).toEqual({ kind: 'tool', label: 'Air' });
  });

  test('falls back to a generic service for programs it does not know', () => {
    expect(kindOf('my-server', '/opt/my-server --listen 9000')).toEqual({ kind: 'service', label: 'Service' });
  });

  test('a folder named like a framework is not mistaken for it', () => {
    expect(kindOf('node', 'node /work/vite-shop/server.js')).toEqual({ kind: 'service', label: 'Node.js' });
  });

  // Command lines are arbitrary text. A token that names something on Object.prototype must not
  // be mistaken for a framework (React cannot render the object or function it would return).
  test.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', '__defineGetter__'])(
    'a command-line argument named %s is just an argument',
    (token) => {
      for (const command of [`node server.js ${token}`, `node /work/${token}.js`, `python3 -m ${token}`, token]) {
        const { kind, label } = describeProcess({ name: 'node', command, category: 'app' });
        expect(typeof label).toBe('string');
        expect(['Node.js', 'Service']).toContain(label);
        expect(kind).toBe('service');
      }
    },
  );

  test('such a process renders without taking the dashboard down', () => {
    const { container } = render(
      <KindBadge process={{ name: 'node', command: 'node server.js __proto__ constructor', category: 'app' }} />,
    );

    expect(container).toHaveTextContent('Node.js');
  });
});
