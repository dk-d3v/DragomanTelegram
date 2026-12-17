import {
  chatKey, DEFAULT_SETTINGS, loadAssignments, loadSettings, onStoredChange,
  type ChatAssignment, type Language, type Settings, type StorageArea,
} from './settings.ts';

/** Knows the settings and the language of each chat without waiting for the storage. */
export class ChatLanguages {
  readonly #storage: StorageArea;
  #settings: Settings = DEFAULT_SETTINGS;
  #assignments = new Map<string, ChatAssignment>();

  constructor(storage: StorageArea, onChange: () => void) {
    this.#storage = storage;
    onStoredChange(
      storage,
      (settings) => {
        this.#settings = settings;
        onChange();
      },
      (chatId, assignment) => {
        if (assignment) this.#assignments.set(chatId, assignment);
        else this.#assignments.delete(chatId);
        onChange();
      },
    );
  }

  async load(): Promise<void> {
    this.#settings = await loadSettings(this.#storage);
    this.#assignments = await loadAssignments(this.#storage);
  }

  get settings(): Settings {
    return this.#settings;
  }

  /** True when at least one chat is translated. */
  get hasAnyLanguage(): boolean {
    return [...this.#assignments.keys()].some((chatId) => this.languageOf(chatId) !== null);
  }

  /** Null for an unassigned chat, and when the assigned language was deleted. */
  languageOf(chatId: string): Language | null {
    const id = this.#assignments.get(chatId)?.languageId;
    return this.#settings.languages.find((language) => language.id === id) ?? null;
  }

  /** The change event of the storage brings the new assignment into effect. */
  async assign(chat: { id: string; title: string }, languageId: string | null): Promise<void> {
    if (languageId === null) await this.#storage.remove(chatKey(chat.id));
    else await this.#storage.set({ [chatKey(chat.id)]: { languageId, title: chat.title } satisfies ChatAssignment });
  }
}
