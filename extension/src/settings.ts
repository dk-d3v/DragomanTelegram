/** The stored data of the extension (ADR-0008). */

export const MODELS = ['haiku', 'sonnet', 'opus'] as const;
export const MAX_CONTEXT = 50;
const SETTINGS_KEY = 'settings';

export interface Language {
  id: string;
  name: string;
  /** The owner's guidance for this language, used in both directions (ADR-0006). */
  prompt: string;
}

export interface Settings {
  model: (typeof MODELS)[number];
  contextSize: number;
  languages: Language[];
  /** Answer the contest bot of the one group it is made for, and send the answer (contest.ts). */
  contestAnswers: boolean;
}

export interface ChatAssignment {
  languageId: string;
  title: string;
}

export interface StorageArea {
  getKeys(): Promise<string[]>;
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  onChanged: { addListener(listener: (changes: Record<string, { newValue?: unknown }>) => void): void };
}

/**
 * The owner's starter prompts (2026-12-16). They name no chat application, so the
 * same text serves this extension and its Telegram version.
 */
const ENGLISH_PROMPT = [
  'I chat in English with people from different countries, and many of them are not native speakers.',
  'When you translate my Turkish into English, write plain, everyday English that a non-native speaker follows easily: common words, short sentences and contractions such as "don\'t" and "I\'m". Keep it as casual or as polite as my Turkish is: Turkish shows politeness with "siz" and with verb endings, and English has to carry it in the choice of words.',
  'When the partner uses abbreviations or chat slang, give me the plain meaning in Turkish.',
].join('\n\n');

const ARABIC_PROMPT = [
  'I chat with people from Egypt and Algeria, mostly casual everyday talk. I cannot read Arabic, so I cannot check or fix a translation before it is sent.',
  'When you translate my Turkish into Arabic, write in the dialect the partner uses in the context messages: Egyptian Arabic for an Egyptian, Algerian Darija for an Algerian. Keep to that one dialect for the whole message, because a mix reads as odd to both. Use the script the partner uses as well: Arabic letters, or Latin letters if that is how they write. If the context does not show their dialect, write simple Modern Standard Arabic in short, chat-like sentences, since both Egyptians and Algerians understand it.',
  'Arabic marks the gender of the person addressed. Take it from the context; if the context does not show it, use the masculine form.',
  'If something I wrote can be read two ways and the context does not settle it, keep it just as open in Arabic, because a guess I cannot check may say something I did not mean.',
].join('\n\n');

export const DEFAULT_SETTINGS: Settings = {
  model: 'haiku',
  contextSize: 15,
  languages: [
    { id: 'en', name: 'İngilizce', prompt: ENGLISH_PROMPT },
    { id: 'ar', name: 'Arapça', prompt: ARABIC_PROMPT },
  ],
  contestAnswers: false,
};

export function parseSettings(value: unknown): Settings {
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Settings, unknown>>;
  const languages = Array.isArray(stored.languages)
    ? stored.languages.filter((l): l is Language => typeof l?.id === 'string' && typeof l.name === 'string' && typeof l.prompt === 'string')
    : DEFAULT_SETTINGS.languages;
  return {
    model: MODELS.find((model) => model === stored.model) ?? DEFAULT_SETTINGS.model,
    contextSize: isContextSize(stored.contextSize) ? stored.contextSize : DEFAULT_SETTINGS.contextSize,
    languages,
    contestAnswers: stored.contestAnswers === true,
  };
}

export interface Problem {
  /** `name:<language id>` or `context`. */
  field: string;
  text: string;
}

export function problemsIn(settings: Settings): Problem[] {
  const problems: Problem[] = [];
  const names = new Set<string>();
  for (const { id, name } of settings.languages) {
    const key = name.trim().toLocaleLowerCase('tr');
    if (!key) problems.push({ field: `name:${id}`, text: 'Dilin adını yazın.' });
    else if (names.has(key)) problems.push({ field: `name:${id}`, text: 'Bu adda bir dil zaten var.' });
    names.add(key);
  }
  if (!isContextSize(settings.contextSize)) {
    problems.push({ field: 'context', text: `0 ile ${MAX_CONTEXT} arasında bir tam sayı yazın.` });
  }
  return problems;
}

function isContextSize(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_CONTEXT;
}

export async function loadSettings(storage: StorageArea): Promise<Settings> {
  return parseSettings((await storage.get([SETTINGS_KEY]))[SETTINGS_KEY]);
}

export async function saveSettings(storage: StorageArea, settings: Settings): Promise<void> {
  await storage.set({ [SETTINGS_KEY]: settings });
}

const CHAT_PREFIX = 'chat:';

export const chatKey = (chatId: string): string => CHAT_PREFIX + chatId;

/** All chats with a language, by chat id. */
export async function loadAssignments(storage: StorageArea): Promise<Map<string, ChatAssignment>> {
  const keys = (await storage.getKeys()).filter((key) => key.startsWith(CHAT_PREFIX));
  const stored = await storage.get(keys);
  return new Map(Object.entries(stored).map(([key, value]) => [key.slice(CHAT_PREFIX.length), value as ChatAssignment]));
}

/** Reports the parts of the stored data that changed, in this or another page of the extension. */
export function onStoredChange(
  storage: StorageArea,
  onSettings: (settings: Settings) => void,
  onAssignment: (chatId: string, assignment: ChatAssignment | null) => void,
): void {
  storage.onChanged.addListener((changes) => {
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key === SETTINGS_KEY) onSettings(parseSettings(newValue));
      if (key.startsWith(CHAT_PREFIX)) onAssignment(key.slice(CHAT_PREFIX.length), (newValue as ChatAssignment | undefined) ?? null);
    }
  });
}
