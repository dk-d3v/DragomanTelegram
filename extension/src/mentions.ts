/** A member mentioned with "@" in the message box. */
export interface Mention {
  /** What the box shows. */
  name: string;
  /** Telegram's link to the member, "tg://user?id=…", known once the box was copied. */
  link?: string;
}

/** The content of the message box in order: text and mentions. */
export type BoxPart = string | Mention;

/** The content as the reader sees it. */
export function shown(parts: BoxPart[]): string {
  return parts.map((part) => (typeof part === 'string' ? part : part.name)).join('');
}

interface Hidden {
  /** The text for the translator. */
  text: string;
  /** Puts the mentions into the translation. Null when it does not hold each of them exactly once. */
  restore: (translation: string) => BoxPart[] | null;
}

/**
 * Writes "@member1" for each mention. The translator can move it like a name but
 * has no reason to change it, and it does not learn who was mentioned.
 */
export function hideMentions(parts: BoxPart[]): Hidden {
  const typed = shown(parts);
  const mentions = new Map<string, Mention>();
  let number = 0;
  const text = parts.map((part) => {
    if (typeof part === 'string') return part;
    let placeholder: string;
    do placeholder = `@member${++number}`;
    while (typed.includes(placeholder)); // The owner may have typed the same.
    mentions.set(placeholder, part);
    return placeholder;
  }).join('');

  const restore = (translation: string): BoxPart[] | null => {
    const pieces = translation.split(/(@member\d+)/);
    const isWhole = [...mentions.keys()].every((placeholder) => pieces.filter((piece) => piece === placeholder).length === 1);
    return isWhole ? pieces.filter((piece) => piece !== '').map((piece) => mentions.get(piece) ?? piece) : null;
  };
  return { text: text.trim(), restore };
}

/** A Telegram user name after "@": 5 to 32 letters, digits or underscores, starting with a letter. */
const USER_NAME = /(?<![\w@.])@([A-Za-z][A-Za-z0-9_]{4,31})(?![\w@])/g;
const PLACEHOLDER = /@member\d+/g;

/**
 * Hides the people named in one request from the translator: mentions in messages and
 * user names typed as text become "@memberN", the same name always the same number.
 */
export class MentionMask {
  readonly #numbers = new Map<string, string>();
  readonly #names = new Map<string, string>();
  #next: number;

  /** `used` placeholders are taken already, by the mentions of the message box. */
  constructor(used = 0) {
    this.#next = used + 1;
  }

  /** `names` are the mentions Telegram marked in the text. */
  hide(text: string, names: string[]): string {
    let hidden = text;
    for (const name of [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)) {
      hidden = hidden.split(name).join(this.#placeholder(name));
    }
    return hidden.replace(USER_NAME, (match) => (/^@member\d+$/.test(match) ? match : this.#placeholder(match)));
  }

  /** Puts the names back into a translation. */
  show(text: string): string {
    return text.replace(PLACEHOLDER, (placeholder) => this.#names.get(placeholder) ?? placeholder);
  }

  #placeholder(name: string): string {
    let placeholder = this.#numbers.get(name);
    if (!placeholder) {
      placeholder = `@member${this.#next++}`;
      this.#numbers.set(name, placeholder);
      this.#names.set(placeholder, name);
    }
    return placeholder;
  }
}
