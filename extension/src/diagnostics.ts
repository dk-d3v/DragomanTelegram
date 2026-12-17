import type { ErrorCode } from '../../shared/protocol.ts';
import type { StorageArea } from './settings.ts';

/** What the status panel shows about the past. Never holds message text. */
const LAST_ERROR = 'lastError';
const PAGE_PROBLEM = 'pageProblem';

export interface Diagnostics {
  lastError: { code: ErrorCode; detail: string; at: number } | null;
  pageProblem: { missing: string[]; at: number } | null;
}

export async function recordError(storage: StorageArea, code: ErrorCode, detail: string): Promise<void> {
  if (code === 'CANCELLED') return;
  await storage.set({ [LAST_ERROR]: { code, detail, at: Date.now() } });
}

export async function recordPageProblem(storage: StorageArea, missing: string[] | null): Promise<void> {
  if (missing) await storage.set({ [PAGE_PROBLEM]: { missing, at: Date.now() } });
  else await storage.remove(PAGE_PROBLEM);
}

export async function loadDiagnostics(storage: StorageArea): Promise<Diagnostics> {
  const stored = (await storage.get([LAST_ERROR, PAGE_PROBLEM])) as Partial<Diagnostics>;
  return { lastError: stored.lastError ?? null, pageProblem: stored.pageProblem ?? null };
}
