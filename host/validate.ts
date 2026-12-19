import { MAX_ITEMS, type HostRequest } from '../shared/protocol.ts';

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFilled = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

// The model becomes a command line argument, so it must not read as an option.
const isModel = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9.\-[\]]*$/i.test(value);

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function parseRequest(value: unknown): HostRequest {
  check(isObject(value), 'request is not an object');
  check(isFilled(value.id), 'id is missing');
  if (value.type === 'status') return { id: value.id, type: 'status' };
  if (value.type === 'cancel') {
    check(isFilled(value.targetId), 'targetId is missing');
    return { id: value.id, type: 'cancel', targetId: value.targetId };
  }
  if (value.type === 'contest') {
    const { model, text } = value;
    check(isModel(model), 'invalid model');
    check(isFilled(text), 'text is missing');
    return { id: value.id, type: 'contest', model, text };
  }
  check(value.type === 'translate', 'unknown request type');

  const { priority, direction, language, prompt, model, mixed, context, items } = value;
  check(mixed === undefined || mixed === true, 'invalid mixed');
  check(priority === 'outgoing' || priority === 'incoming', 'unknown priority');
  check(direction === 'toPartner' || direction === 'toOwner', 'unknown direction');
  check(isFilled(language), 'language is missing');
  check(typeof prompt === 'string', 'prompt is not text');
  check(isModel(model), 'invalid model');
  check(Array.isArray(context), 'context is not a list');
  check(Array.isArray(items) && items.length >= 1 && items.length <= MAX_ITEMS, `items must hold 1 to ${MAX_ITEMS} entries`);
  check(context.filter((entry) => isObject(entry) && entry.repliedTo !== undefined).length <= 1, 'more than one replied message');

  return {
    id: value.id, type: 'translate', priority, direction, language, prompt, model,
    ...(mixed ? { mixed } : {}),
    context: context.map((entry: unknown) => {
      check(isObject(entry) && (entry.from === 'partner' || entry.from === 'owner') && typeof entry.text === 'string', 'invalid context entry');
      const { from, text, speaker, repliedTo } = entry;
      check(speaker === undefined || (typeof speaker === 'number' && Number.isInteger(speaker) && speaker >= 1), 'invalid speaker');
      check(repliedTo === undefined || repliedTo === true, 'invalid repliedTo');
      return {
        from,
        ...(speaker === undefined ? {} : { speaker }),
        ...(repliedTo === undefined ? {} : { repliedTo }),
        text,
      };
    }),
    items: items.map((entry: unknown, index) => {
      check(isObject(entry) && isFilled(entry.key) && isFilled(entry.text), 'invalid item');
      check(items.findIndex((other) => isObject(other) && other.key === entry.key) === index, 'duplicate item key');
      return { key: entry.key, text: entry.text };
    }),
  };
}
