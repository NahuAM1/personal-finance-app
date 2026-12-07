import type { TestProject } from 'vitest/node';
import { readLocalStack } from '../../scripts/local-supabase';
import type { LocalStack } from '../../scripts/local-supabase';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The local Supabase stack, read once per run: `inject('localStack')`. */
    localStack: LocalStack;
  }
}

/**
 * Reads the local stack once for every test file of the db project, instead of asking the
 * CLI, through WSL, once per file. It still refuses a stack that is not on this machine.
 */
export default function setup(project: TestProject): void {
  project.provide('localStack', readLocalStack());
}
