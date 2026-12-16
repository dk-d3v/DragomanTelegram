import { appendFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MAX_BYTES = 1024 * 1024;

export type Log = (line: string) => void;

/**
 * Writes host.log in the folder when a file named log.on is there. The lines
 * name requests, codes and times; callers must never pass message text.
 */
export function openLog(folder: string): Log {
  if (!existsSync(join(folder, 'log.on'))) return () => {};
  const file = join(folder, 'host.log');
  try {
    if (existsSync(file) && statSync(file).size > MAX_BYTES) rmSync(file);
  } catch { /* Another host is using it. */ }
  return (line) => {
    try {
      appendFileSync(file, `${new Date().toISOString()} ${process.pid} ${line}\n`);
    } catch { /* A log that cannot be written must not stop a translation. */ }
  };
}
