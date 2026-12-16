import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

const KEPT = new Set(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_GIT_BASH_PATH']);

/**
 * The environment for a worker. An API key would move billing away from the
 * subscription, and variables of a surrounding Claude Code session (present when
 * Chrome was started by one) change how the worker behaves.
 */
export function workerEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => KEPT.has(name.toUpperCase()) || !/^(ANTHROPIC_|CLAUDE)/i.test(name)),
  );
}

/** Full path of claude.exe, or null. Chrome may start the host with a shorter PATH than a terminal has. */
export function findClaude(env: NodeJS.ProcessEnv = process.env): string | null {
  const path = Object.entries(env).find(([name]) => name.toUpperCase() === 'PATH')?.[1] ?? '';
  const folders = [...path.split(delimiter).filter(Boolean), join(homedir(), '.local', 'bin')];
  return folders.map((folder) => join(folder, 'claude.exe')).find((file) => existsSync(file)) ?? null;
}
