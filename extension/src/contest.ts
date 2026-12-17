import type { HostResponse } from '../../shared/protocol.ts';
import { PROBLEMS } from './message-view.ts';
import type { TelegramPage } from './page-adapter.ts';

/**
 * The one group and the one bot this is made for (docs/superpowers/specs/2026-12-17-contest-autoanswer-design.md),
 * read from the live page on 2026-12-17: "International Friendship Chat (IFC) | English Group"
 * and "Scramble Word Bot" (@ScrambleWordBot). Another bot of the group asks similar questions
 * and is left alone.
 */
export const CONTEST_CHAT_ID = '-1001604202383';
export const CONTEST_BOT_ID = '8115095173';

/** More messages than this added in one step are history that was loaded, not messages that arrived. */
const MOST_AT_ONCE = 10;
/** An answer is a word or a short phrase; anything longer is an explanation that must not reach the group. */
const LONGEST_ANSWER = 60;

export interface ContestParts {
  page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage' | 'senderOf' | 'readBox' | 'replaceBox' | 'send'>;
  /** The owner's switch on the options page. */
  isOn: () => boolean;
  ask: (text: string) => Promise<HostResponse>;
  /** Shows a line under the question. */
  note: (id: string, text: string) => void;
}

/** True when the answer is made of exactly the given letters, whatever their case. */
export function usesLetters(answer: string, letters: string): boolean {
  const sorted = (text: string) => [...text.toLocaleUpperCase('en').replace(/[^\p{L}]/gu, '')].sort().join('');
  return sorted(answer) === sorted(letters);
}

/**
 * Answers the questions the contest bot posts while the group is open, and sends the answer
 * without the owner pressing Enter. Each doubtful case ends with nothing sent.
 */
export class ContestAnswerer {
  readonly #parts: ContestParts;
  /** The highest message id seen in the group; null until it was looked at with the switch on. */
  #newest: number | null = null;
  readonly #handled = new Set<string>();

  constructor(parts: ContestParts) {
    this.#parts = parts;
  }

  /** To be called after every change of the page. */
  scan(): void {
    const { page } = this.#parts;
    if (!this.#isHere()) {
      this.#newest = null; // Coming back, the questions on screen are history.
      return;
    }
    const ids = page.messageIds();
    if (!ids) return;
    // A message that is still being sent has a temporary id with a fraction.
    const numbers = ids.map(Number).filter(Number.isInteger);
    const before = this.#newest;
    this.#newest = Math.max(before ?? 0, ...numbers);
    if (before === null) return;
    const added = numbers.filter((number) => number > before);
    if (added.length > MOST_AT_ONCE) return;
    for (const id of added.map(String)) {
      const message = page.readMessage(id);
      if (this.#handled.has(id) || message?.author !== 'partner' || !message.text || page.senderOf(id) !== CONTEST_BOT_ID) continue;
      this.#handled.add(id);
      void this.#answer(id, message.text);
    }
  }

  #isHere(): boolean {
    return this.#parts.isOn() && this.#parts.page.openChat()?.id === CONTEST_CHAT_ID;
  }

  /** True when the bot posted after the question, which then is answered or over. */
  #isPassed(id: string): boolean {
    const { page } = this.#parts;
    const ids = page.messageIds() ?? [];
    return ids.slice(ids.indexOf(id) + 1).some((later) => page.senderOf(later) === CONTEST_BOT_ID);
  }

  async #answer(id: string, text: string): Promise<void> {
    const { page, ask, note } = this.#parts;
    const response = await ask(text);
    if (response.type === 'error') return note(id, `Yarışma: cevap alınamadı (${PROBLEMS[response.code]})`);
    if (response.type !== 'contest' || response.answer === null) return;
    // The question is no longer on screen; neither is the place for a note.
    if (!this.#isHere()) return;
    const { answer, letters } = response;
    const skip = (reason: string) => note(id, `Yarışma: cevap gönderilmedi (${reason})`);
    if (answer.length > LONGEST_ANSWER || /[\r\n]/.test(answer)) return skip('cevap çok uzun');
    if (letters !== null && !usesLetters(answer, letters)) return skip(`${answer} harflere uymuyor`);
    if (this.#isPassed(id)) return skip('bot yeni bir mesaj attı');
    const box = page.readBox();
    if (box && box.text.trim() !== '') return skip('kutuda yazınız vardı');

    const isHere = () => this.#isHere() && !this.#isPassed(id);
    const isSent = box !== null
      && (await page.replaceBox(answer, isHere)) === 'replaced'
      && (await page.send(answer, isHere)) === 'sent';
    note(id, isSent ? `Dragoman cevap verdi: ${answer}` : 'Yarışma: cevap gönderilemedi');
  }
}
