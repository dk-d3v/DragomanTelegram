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
