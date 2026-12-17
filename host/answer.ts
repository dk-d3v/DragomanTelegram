import type { TranslationItem } from '../shared/protocol.ts';

/**
 * True when a translation repeats its whole source next to the translation, which is how a
 * model explains a text it found unclear (seen on 2026-12-17: "ne olduki ?" became
 * "What happened? (ne olduki? — ...)"). Such a text must not reach the chat. A source that
 * is one word counts only with a sign of a note, since a name may stand in a longer sentence.
 */
function isExplained(source: string, translation: string): boolean {
  const words = (text: string) => text.toLocaleLowerCase('tr').match(/[\p{L}\p{N}@]+/gu) ?? [];
  const from = words(source);
  const into = words(translation);
  if (from.length === 0 || from.join(' ') === into.join(' ')) return false;
  const isRepeated = into.some((_, start) => from.every((word, index) => into[start + index] === word));
  return isRepeated && (from.length >= 2 || /[()=]/.test(translation));
}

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
    const source = requested.find(({ key }) => key === item.key);
    if (source && isExplained(source.text, item.text)) return null;
    texts.set(item.key, item.text);
  }
  if (!requested.every(({ key }) => texts.has(key))) return null;
  return requested.map(({ key }) => ({ key, text: texts.get(key)! }));
}
