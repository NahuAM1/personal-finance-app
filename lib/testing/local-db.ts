import postgres from 'postgres';
import type { ReservedSql, Sql } from 'postgres';
import { assertLocalDbUrl } from '@/scripts/local-supabase';

// Statements straight to the database of the local Supabase stack, for integration tests:
// what no API role can ask. One connection per test file stays open, instead of a
// `docker exec psql` per statement. It only ever reaches this machine.

/** What a statement answers: a value as the server writes it, or null. */
type Cell = Buffer | null;
/** A row, a result of rows, or the results of several statements. */
type Output = Cell | readonly Output[];

/** One for the file, and room for the sessions that hold a transaction open at once. */
const CONNECTIONS = 4;

/** As `psql -qAt` prints them: a line per row, its columns joined by `|`, null as nothing. */
function linesOf(output: readonly Output[]): string[] {
  if (output.length === 0) return [];
  const lines: string[] = [];
  const cells: string[] = [];
  for (const item of output) {
    if (Array.isArray(item)) lines.push(...linesOf(item));
    else cells.push(item === null ? '' : item.toString('utf8'));
  }
  return cells.length > 0 ? [cells.join('|')] : lines;
}

async function runOn(connection: ReservedSql, statements: string): Promise<string> {
  try {
    const output = await connection.unsafe(statements).raw().simple();
    return linesOf(output).join('\n').trim();
  } catch (error) {
    // A transaction that the statements began is not left open, failed, for the next ones.
    await connection.unsafe('rollback').simple().then(
      (): void => {},
      (): void => {},
    );
    throw error;
  }
}

/** A connection of its own, for a transaction that stays open while others run. */
export interface LocalSession {
  /** The process of the database that serves it. */
  readonly pid: number;
  /** Runs statements, several at once if need be, and answers as `psql -qAt` prints them. */
  run(statements: string): Promise<string>;
  release(): void;
}

export interface LocalDb {
  /** Runs statements one call after another, as `psql -qAt` would, and answers what it prints. */
  run(statements: string): Promise<string>;
  reserve(): Promise<LocalSession>;
  /** Ends the process of a session from the server: whatever it waits for or holds. */
  terminate(pid: number): Promise<void>;
  /** The statements of others that wait for a lock now, each as `pid query_start`. */
  lockWaits(): Promise<string[]>;
  end(): Promise<void>;
}

/** Connects lazily, on the first statement; `url` must be on this machine. */
export function connectLocalDb(url: string): LocalDb {
  assertLocalDbUrl(url);
  const pool: Sql = postgres(url, {
    max: CONNECTIONS,
    // `rollback` without a transaction warns; functions may notice. Neither is an answer.
    onnotice: false,
    connection: { application_name: 'db-tests' },
  });
  let own: Promise<ReservedSql> | null = null;
  let queue: Promise<void> = Promise.resolve();

  const run = (statements: string): Promise<string> => {
    // One after another: a failed transaction is rolled back before the next statements.
    own ??= pool.reserve();
    const connection = own;
    const answer = queue.then(async (): Promise<string> => runOn(await connection, statements));
    queue = answer.then(
      (): void => {},
      (): void => {},
    );
    return answer;
  };

  return {
    run,
    reserve: async (): Promise<LocalSession> => {
      const connection = await pool.reserve();
      const pid = Number(await runOn(connection, 'select pg_catalog.pg_backend_pid();'));
      return {
        pid,
        run: (statements: string): Promise<string> => runOn(connection, statements),
        release: (): void => connection.release(),
      };
    },
    terminate: async (pid: number): Promise<void> => {
      await run(`select pg_catalog.pg_terminate_backend(${Math.trunc(pid)});`);
    },
    lockWaits: async (): Promise<string[]> => {
      const waits = await run(
        `select pid || ' ' || query_start from pg_catalog.pg_stat_activity
         where wait_event_type = 'Lock' and pid <> pg_catalog.pg_backend_pid() order by 1;`,
      );
      return waits === '' ? [] : waits.split('\n');
    },
    end: async (): Promise<void> => {
      if (own !== null) (await own).release();
      await pool.end({ timeout: 5 });
    },
  };
}

/** The URL of the same local database for another role: a local stack gives them all one password. */
export function localDbUrlAs(dbUrl: string, role: string): string {
  assertLocalDbUrl(dbUrl);
  const url = new URL(dbUrl);
  url.username = role;
  return url.toString();
}
