import { ClaudeEngine, TIME_LIMITS_MS } from './engine.ts';
import { findClaude } from './environment.ts';
import { runHost } from './host.ts';
import { openLog } from './log.ts';

const engine = new ClaudeEngine({ command: findClaude(), findCommand: () => findClaude(), env: process.env, timeLimitsMs: TIME_LIMITS_MS });
engine.warmUp('haiku');
await runHost(process.stdin, process.stdout, engine, openLog(import.meta.dirname)).catch(() => { process.exitCode = 1; });
process.exit();
