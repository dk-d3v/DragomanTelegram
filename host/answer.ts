import type { TranslationItem } from '../shared/protocol.ts';

/** Returns the translations in request order, or null when the answer does not fit the request. */
export function parseAnswer(answer: string, requested: TranslationItem[]): TranslationItem[] | null {
  const body = answer.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const items = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length !== requested.length) return null;

  const texts = new Map<string, string>();
  for (const item of items) {
    if (typeof item?.key !== 'string' || typeof item.text !== 'string' || item.text.trim() === '') return null;
    texts.set(item.key, item.text);
  }
  if (!requested.every(({ key }) => texts.has(key))) return null;
  return requested.map(({ key }) => ({ key, text: texts.get(key)! }));
}
