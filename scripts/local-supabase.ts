import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Connection values of the local Supabase stack (`npm run db:start`). */
export interface LocalStack {
  apiUrl: string;
  publishableKey: string;
  secretKey: string;
  /** The Postgres URL of the stack, as the `postgres` role. */
  dbUrl: string;
}

/** Only this machine: a URL of another host is refused. */
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)$/;

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
// The wrapper runs the CLI through WSL on Windows, where the Windows binary is blocked.
const CLI_WRAPPER = fileURLToPath(new URL('./supabase-cli.mjs', import.meta.url));

/** Parses the `KEY="value"` lines printed by `supabase status -o env`. */
function parseStatus(output: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (match?.[1] && match[2]) values.set(match[1], match[2]);
  }
  return values;
}

function required(values: Map<string, string>, key: string): string {
  const value = values.get(key);
  if (!value) {
    throw new Error(`Local Supabase did not report ${key}. Start it with "npm run db:start".`);
  }
  return value;
}

function readStatus(): string {
  try {
    return execFileSync(process.execPath, [CLI_WRAPPER, 'status', '-o', 'env'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error('Local Supabase is not running. Start it with "npm run db:start".');
  }
}

/** Reads the local stack only, and refuses anything that is not on this machine. */
export function readLocalStack(): LocalStack {
  const values = parseStatus(readStatus());
  const apiUrl = required(values, 'API_URL');

  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(apiUrl)) {
    throw new Error(`Refusing to use a Supabase stack that is not local: ${apiUrl}`);
  }

  const dbUrl = required(values, 'DB_URL');
  assertLocalDbUrl(dbUrl);

  return {
    apiUrl,
    publishableKey: required(values, 'PUBLISHABLE_KEY'),
    secretKey: required(values, 'SECRET_KEY'),
    dbUrl,
  };
}

/** Refuses a Postgres URL that is not on this machine. The error names the host only. */
export function assertLocalDbUrl(dbUrl: string): void {
  const url = new URL(dbUrl);
  if (!/^postgres(ql)?:$/.test(url.protocol) || !LOCAL_HOST.test(url.hostname)) {
    throw new Error(`Refusing to use a database that is not local: ${url.host}`);
  }
}
