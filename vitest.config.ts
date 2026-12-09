import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = {
  '@': fileURLToPath(new URL('./', import.meta.url)),
  // `server-only` throws outside a React Server Components bundle; tests
  // import server modules directly, so it resolves to an empty module.
  'server-only': fileURLToPath(new URL('./lib/testing/server-only-stub.ts', import.meta.url)),
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'node',
          include: ['**/*.test.ts'],
          exclude: ['node_modules', '.next', 'supabase/tests/**'],
          // The files of a worker share one module graph: the packages they import (`ai`, the
          // providers, zod) are loaded once per worker instead of once per file. Vitest still
          // runs each file's own modules and `vi.mock` again; what a file stubs is undone.
          isolate: false,
          unstubEnvs: true,
          unstubGlobals: true,
        },
      },
      {
        // Components, rendered to the markup that the server sends, as AUREN tests them: no
        // browser and no testing library, only react-dom/server. Next keeps the JSX of
        // tsconfig.json as it is; here it becomes calls of the automatic runtime of React.
        resolve: { alias },
        oxc: { jsx: { runtime: 'automatic' } },
        test: {
          name: 'components',
          environment: 'node',
          include: ['**/*.test.tsx'],
          exclude: ['node_modules', '.next', 'supabase/tests/**'],
        },
      },
      {
        // Integration tests against the local Supabase stack (npm run db:start).
        resolve: { alias },
        test: {
          name: 'db',
          environment: 'node',
          include: ['supabase/tests/**/*.db.test.ts'],
          // Reads the local stack once per run and gives it to every file with `inject`.
          globalSetup: ['supabase/tests/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
