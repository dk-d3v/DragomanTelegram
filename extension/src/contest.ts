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
/** A question older than this many minutes, by the time on its bubble, is history; the bubble shows whole minutes. */
const NEWEST_MINUTES = 1;

export interface ContestParts {
  page: Pick<TelegramPage,
    | 'openChat' | 'messageIds' | 'readMessage' | 'senderOf' | 'messageTime' | 'readBox' | 'replaceBox' | 'send' | 'clearBox'
    | 'hasOtherUse' | 'isBoxCovered' | 'isBotWriting' | 'isDialogOpen'>;
  /** The owner's switch on the options page. */
  isOn: () => boolean;
  /** True while Enter is translating and sending the owner's own text. */
  isBoxBusy: () => boolean;
  now: () => Date;
  ask: (text: string) => Promise<HostResponse>;
  /** Shows a line under the question. */
  note: (id: string, text: string) => void;
}

/** True when the answer is made of exactly the given letters, whatever their case. */
export function usesLetters(answer: string, letters: string): boolean {
  const sorted = (text: string) => [...text.toLocaleUpperCase('en').replace(/[^\p{L}]/gu, '')].sort().join('');
  return sorted(answer) === sorted(letters);
}

/** True when a bubble's time, "18:08" or "6:08 PM", is at most NEWEST_MINUTES before now. */
function isRecent(time: string, now: Date): boolean {
  const [, hours, minutes, half] = /(\d{1,2}):(\d{2})\s*([AP]M)?/i.exec(time) ?? [];
  if (hours === undefined || minutes === undefined) return false;
  const hour = half ? (Number(hours) % 12) + (/p/i.test(half) ? 12 : 0) : Number(hours);
  const age = (now.getHours() * 60 + now.getMinutes() - (hour * 60 + Number(minutes)) + 24 * 60) % (24 * 60);
  return age <= NEWEST_MINUTES;
}

/** The letters of a text, upper-cased, without spaces or marks. */
const lettersOf = (text: string) => text.toLocaleUpperCase('en').replace(/[^\p{L}]/gu, '');

/**
 * Answers the questions the contest bot posts while the group is open, and sends the answer
 * without the owner pressing Enter. Each doubtful case ends with nothing sent.
 */
export class ContestAnswerer {
  readonly #parts: ContestParts;
  /** The highest message id seen in the group; null until it was looked at with the switch on. */
  #newest: number | null = null;
  readonly #handled = new Set<string>();
  #filling = 0;

  constructor(parts: ContestParts) {
    this.#parts = parts;
  }

  /** True while an answer is being put in the box and sent; Enter has to wait. */
  get isFilling(): boolean {
    return this.#filling > 0;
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
      // Telegram loads newer messages in slices after a jump, which look like arrivals.
      if (!isRecent(page.messageTime(id) ?? '', this.#parts.now())) continue;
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
    const index = ids.indexOf(id);
    if (index === -1) return true;
    return ids.slice(index + 1).some((later) => page.senderOf(later) === CONTEST_BOT_ID);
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
    // The letters come from the model as well, so they have to stand in the question.
    if (letters !== null && !lettersOf(text).includes(lettersOf(letters))) return skip('harfler soruda yok');
    if (letters !== null && !usesLetters(answer, letters)) return skip(`${answer} harflere uymuyor`);
    if (this.#isPassed(id)) return skip('bot yeni bir mesaj attı');
    const box = page.readBox();
    if (box && (box.text !== '' || !box.isWhole)) return skip('kutuda yazınız vardı');
    if (!box) return note(id, 'Yarışma: cevap gönderilemedi');
    const isBoxInUse = this.#parts.isBoxBusy() || page.hasOtherUse() || page.isBoxCovered() || page.isBotWriting() || page.isDialogOpen();
    if (isBoxInUse) return skip('kutu kullanımdaydı');

    const isHere = () => this.#isHere() && !this.#isPassed(id);
    this.#filling++;
    try {
      const filled = await page.replaceBox(answer, isHere);
      const result = filled === 'replaced' ? await page.send(answer, isHere) : filled;
      if (result === 'sent') return note(id, `Dragoman cevap verdi: ${answer}`);
      if (result === 'unclear') return note(id, 'Yarışma: cevap gitmiş olabilir');
      // The answer must not wait in the box for the owner's next Enter.
      if (page.readBox()?.text === answer) await page.clearBox(() => this.#isHere());
      note(id, 'Yarışma: cevap gönderilemedi');
    } finally {
      this.#filling--;
    }
  }
}
