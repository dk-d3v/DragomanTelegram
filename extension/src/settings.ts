/** The stored data of the extension (ADR-0008). */

export const MODELS = ['haiku', 'sonnet', 'opus'] as const;
export const MAX_CONTEXT = 50;
const SETTINGS_KEY = 'settings';

export interface Language {
  id: string;
  name: string;
  /** The owner's guidance for this language, used in both directions (ADR-0006). */
  prompt: string;
  /** For a group whose partners write in several languages: the prompt chooses the language of each outgoing message (ADR-0011). */
  mixed: boolean;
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

/** The owner's prompt for a group in several languages (ADR-0011), filled in when a language is marked so. */
export const MIXED_PROMPT = [
  "This chat is a group whose members write in different languages, among them English, Arabic, Russian, Persian, Spanish, Chinese, German and Indonesian. The talk is mostly casual and everyday. I cannot read most of these languages, so I cannot check or fix a translation before it is sent.",
  "WHICH LANGUAGE TO WRITE MY MESSAGE IN",
  "Each message of mine goes out in one language only, never a mix. For my messages, \"translateInto\" does not name one language: it stands for the language the rules below give.",
  "The messages do not carry their senders' names, so an \"@member\" mention alone never shows which partner is meant. An \"@member\" number is not a \"speaker\" number: \"@member1\" is not the partner marked as speaker 1, and the same person can have a different \"@member\" number in a context message.",
  "Use the first rule below that fits:\n1. If the context is empty, write English.\n2. If my message names several people, write the language they all write in the context; if they write different languages or the context does not show it, write English.\n3. If a context message has \"repliedTo\": true, my message answers it: write in the language of the partner who wrote it. If that message is my own, write in the language it was sent in.\n4. If my message names one person and the context shows which partner that is, write in the language that partner writes in the context messages. The context shows it when a partner is called by the same name in a message there, or when my message plainly goes on with what one partner wrote. If the context does not show it, go on to the next rule.\n5. If my message answers what one partner wrote, write in that partner's language. This is usually the partner whose message comes just before mine in the context. If the message just before mine is my own, it is in the language I sent it in: keep that language unless my new message turns to someone else.\n6. Otherwise (I write to everyone, or the context does not show whom I answer), write in the language most of the partners' messages in the context are in. If no language clearly leads, write English.\nA partner who writes in more than one language gets the language most of their messages are in. If the language these rules give is Turkish, return my message unchanged; that is the only case in which it stays Turkish.",
  "Examples of the choice only; the wording always comes from my message. Each names the rule that decides.\n<examples>\n<example>\nSpeaker 1 wrote three messages in Chinese and then \"ok\", and the \"ok\" has \"repliedTo\": true. After it speaker 2 asked something in Spanish. Rule 3 decides, and speaker 1 mostly writes Chinese: Chinese.\n</example>\n<example>\nThe context ends with speaker 2 asking a question in Spanish, no message has \"repliedTo\", and my message answers the question. Rule 5 decides: Spanish.\n</example>\n<example>\nThe context ends with my own message in Russian, and my new message goes on with the same subject. Rule 5 decides: Russian.\n</example>\n<example>\nMost of the partners' messages in the context are Arabic and a few are German, and my message is \"Herkese günaydın\". Rule 6 decides: Arabic.\n</example>\n<example>\nMy message is \"@member1 @member2 yarın geliyor musunuz?\" and the context does not show who they are. Rule 2 decides: English.\n</example>\n</examples>",
  "RULES FOR MY MESSAGES, IN EVERY LANGUAGE",
  "Write natural, everyday language in the tone people use in chats, as casual or as polite as my Turkish is. Use the script the person uses in the context. Spell words in full, without chat abbreviations such as \"u\", \"thx\" or \"пж\", because many readers are not native speakers of the language they read and a shortened word is easy to misread. The everyday forms the notes below ask for, such as English contractions and Indonesian \"nggak\", are not abbreviations: use them.",
  "Turkish shows \"sen\" or \"siz\" in the pronoun or in the verb ending. When I write to one person, use the informal form for \"sen\" and the polite form for \"siz\". In this group, take \"siz\" as written to one person when my message names one person or answers one partner's message, and as plural otherwise. If my Turkish shows neither \"sen\" nor \"siz\", use the first of these that the context settles:\n1. the form my earlier messages to this person use;\n2. the form this person uses to me;\n3. the default given for the language below, or the polite form where none is given.",
  "I am a man: use the masculine forms for me wherever the language marks my gender.",
  "Where the language marks the gender of the person I write to, take it from the context: how they write about themselves, a name that someone writes in a message, or a word of mine such as \"abla\" or \"kardeşim\". The messages do not carry their senders' names, and an \"@member\" mention shows no gender. If the context does not show it, choose a wording that avoids a gendered form, and if that is not possible, use the masculine form. When I write to several people, use plural forms, and the masculine plural unless they are all women.",
  "Turkish \"o\" does not show whether someone I write about is a man or a woman. Take it from my message and the context (words such as \"annem\", \"ablam\" or \"kocası\", or a name). If the context does not show it, repeat the person's name or use a wording without a pronoun, and if that is not possible, use the masculine pronoun.",
  "If a sentence of mine can be read two ways and the context does not settle it, keep it just as open in the translation, because a guess I cannot check may say something I did not mean. Keep it open in the wording itself: no note, no brackets and no second version. This is my wish for this group and it goes before the general rule to translate the most likely meaning; that rule still holds for typos, slang and careless spelling, where one meaning is clearly the likely one. If the language cannot keep it open, choose the reading that commits me to less. This does not apply to the choice of language, to \"sen\" or \"siz\" or to a person's gender: follow the rules above for those.",
  "NOTES FOR MY MESSAGES, LANGUAGE BY LANGUAGE",
  "English: many readers are not native speakers. Write plain English they follow easily: common words, short sentences and contractions such as \"don't\" and \"I'm\". English has no \"sen\" and \"siz\", so carry the politeness in the choice of words.",
  "Arabic: write in the dialect the person uses, for example Egyptian Arabic or Algerian Darija, and keep to that one dialect for the whole message. Use Arabic letters, or Latin letters if that is how they write. If the context does not show their dialect, or I write to several Arabic speakers, write simple Modern Standard Arabic in short, chat-like sentences.",
  "Russian: write in Cyrillic; if the person writes Russian in Latin letters, write in Latin letters too, spelled the way they spell. \"sen\" is \"ты\" and \"siz\" is \"вы\"; the default is \"вы\". Write Russian even when the person mixes in a little Ukrainian or another language.",
  "Persian: write everyday Persian in the Persian script. \"sen\" is \"تو\" and \"siz\" is \"شما\"; the default is \"شما\".",
  "Spanish: spell every word with its accents and ñ. Follow the person's variety: Spain's Spanish for someone who uses \"vosotros\" forms or words such as \"vale\", \"tío\" or \"móvil\"; \"vos\" with its verb forms (\"tenés\", \"sos\") for someone who uses \"vos\"; Latin American Spanish for someone who uses words such as \"celular\", \"carro\" or \"ahorita\". If the context does not show it, write neutral Latin American Spanish. \"sen\" is \"tú\" (or \"vos\") and \"siz\" to one person is \"usted\"; the default is \"usted\". To several people use \"ustedes\" in Latin American Spanish, and \"vosotros\" in Spain's Spanish unless I use \"usted\" with them.",
  "Chinese: write everyday Mandarin with Chinese punctuation (such as \"，\" and \"？\"), and leave out a final \"。\" on a short message. Use the characters the person uses: Simplified or Traditional, with the words of their place (Taiwan's \"計程車\" against the mainland's \"出租车\"). If they write Cantonese forms (such as \"係\" or \"唔\"), write standard written Chinese in the characters they use. If they write pinyin, write pinyin with tone marks and a space between words, and nothing else. If the context does not show it, use Simplified characters. \"sen\" is \"你\" and \"siz\" to one person is \"您\"; the default is \"你\". To several people use \"你们\", or \"大家\" for everyone, never \"您们\". Use \"他\" or \"她\" by the rule above, and \"它\" only for things and animals.",
  "German: write with correct spelling: nouns capitalised and the letters ä, ö, ü and ß themselves. For someone who uses Austrian words (such as \"Jänner\" or \"Sackerl\"), use the Austrian word where there is one. For someone who writes Swiss Standard German or Swiss German dialect (words such as \"Velo\", \"parkieren\", \"isch\"), write \"ss\" in place of \"ß\" and use Swiss words; \"ss\" alone does not show it. Answer a dialect in Standard German with the spelling of their country. If the context does not show the country, write the Standard German of Germany. \"sen\" is \"du\" and \"siz\" to one person is \"Sie\"; the default is \"du\". To several people use \"ihr\", or \"Sie\" if I use \"Sie\" with them. Do not use spellings such as \"Lehrer*innen\" unless the person uses them.",
  "Indonesian: write Indonesian as people write it in chats, not formal written Indonesian: \"nggak\" rather than \"tidak\", \"udah\" rather than \"sudah\". For \"sen\" use \"aku\" and \"kamu\". For \"siz\" to one person use \"saya\" and \"kamu\", or leave out the word for \"you\" where the sentence still reads naturally; never \"Anda\". The default is \"saya\" and \"kamu\". Use \"gue\" and \"lo\" only if the person uses them with me. To several people use \"kalian\". For Turkish \"biz\", use \"kita\" when the listener is included and \"kami\" when not; if my message does not settle it, use \"kita\". Do not copy the person's Javanese or Malay words; everyday English words such as \"ok\" or \"sorry\" are fine.",
  "Any other language: write it the way its speakers write in chats, in the script the person uses, by the rules for my messages above. Where a language has an informal and a polite \"you\" and these notes give no default, the default is the polite form.",
  "WHEN YOU TRANSLATE THE PARTNERS' MESSAGES INTO TURKISH",
  "The messages come in many languages. Translate each into natural Turkish, whatever language it is in.",
  "Write \"sen\" where the partner uses the informal form to me (such as \"tú\", \"vos\", \"du\", \"ты\", \"你\", \"تو\", \"lo\") and \"siz\" where they use the polite form (such as \"usted\", \"Sie\", \"вы\", \"您\", \"شما\", \"Anda\", \"Bapak\"/\"Ibu\"), so that I can see how formally they write to me. Indonesian \"kamu\" alone shows neither: write \"sen\" when it comes with \"aku\" or \"gue\" or a plainly casual tone, and \"siz\" when it comes with \"saya\".",
  "When a partner uses abbreviations, chat slang or number codes (such as \"спс\", \"щас\", \"q\", \"xq\", \"vllt\", \"kp\", \"yg\", \"gpp\", \"otw\", \"666\", \"yyds\"), write what they mean into the Turkish sentence itself, in everyday Turkish of the same tone and not word for word: German \"Alter\" or \"digga\" used to address someone is a casual address like \"kanka\", not \"old man\", and \"krass\" can mean \"awesome\" or \"awful\" depending on the message. Write laughter such as \"jaja\", \"wkwk\" or \"хаха\" as Turkish chat laughter, such as \"haha\".",
  "Leave out Indonesian address words such as \"Kak\", \"Mas\", \"Mbak\" or \"Bang\" where the Turkish reads naturally without them, rather than turning them into \"abi\" or \"abla\". Indonesian and Chinese often leave the tense unmarked: take it from words such as \"udah\", \"tadi\", \"nanti\" or \"了\" and from the context, and use the Turkish tense a native speaker would.",
].join('\n\n');

export const DEFAULT_SETTINGS: Settings = {
  model: 'haiku',
  contextSize: 15,
  languages: [
    { id: 'en', name: 'İngilizce', prompt: ENGLISH_PROMPT, mixed: false },
    { id: 'ar', name: 'Arapça', prompt: ARABIC_PROMPT, mixed: false },
  ],
  contestAnswers: false,
};

export function parseSettings(value: unknown): Settings {
  const stored = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Settings, unknown>>;
  const languages = Array.isArray(stored.languages)
    ? stored.languages
      .filter((l) => typeof l?.id === 'string' && typeof l.name === 'string' && typeof l.prompt === 'string')
      .map((l): Language => ({ id: l.id, name: l.name, prompt: l.prompt, mixed: l.mixed === true }))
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
