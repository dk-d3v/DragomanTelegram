import { beforeEach, expect, test } from 'vitest';
import type { HostResponse } from '../shared/protocol.ts';
import { CONTEST_BOT_ID, CONTEST_CHAT_ID, ContestAnswerer, usesLetters } from '../extension/src/contest.ts';

const QUESTION = 'Scrambled Word Challenge!\n\nWord: OTENF';

interface FakeMessage { text: string | null; sender: string; own?: boolean }

let chat: string | null;
let messages: Map<string, FakeMessage>;
let box: string;
let isOn: boolean;
let asked: string[];
let answer: (text: string) => HostResponse;
let notes: [string, string][];
let filled: string[];
let sent: string[];
let sendResult: 'sent' | 'failed';
/** Runs just before the answer comes back, as the page may change meanwhile. */
let whileAsking: () => void;
let answerer: ContestAnswerer;

const contest = (answer: string | null, letters: string | null = null): HostResponse => ({ id: 'r', type: 'contest', ms: 5, answer, letters });

beforeEach(() => {
  chat = CONTEST_CHAT_ID;
  messages = new Map([['100', { text: 'hi all', sender: '42' }], ['101', { text: QUESTION, sender: CONTEST_BOT_ID }]]);
  box = '';
  isOn = true;
  asked = [];
  answer = () => contest('OFTEN', 'OTENF');
  notes = [];
  filled = [];
  sent = [];
  sendResult = 'sent';
  whileAsking = () => {};
  answerer = new ContestAnswerer({
    page: {
      openChat: () => (chat ? { id: chat, view: chat, title: 'IFC' } : null),
      messageIds: () => (chat ? [...messages.keys()] : null),
      readMessage: (id) => {
        const message = messages.get(id);
        return message ? { author: message.own ? 'owner' : 'partner', text: message.text, mentions: [] } : null;
      },
      senderOf: (id) => messages.get(id)?.sender ?? null,
      readBox: () => ({ text: box, isWhole: true, parts: [box] }),
      replaceBox: async (content, isHere) => {
        if (!isHere()) return 'untouched';
        filled.push(String(content));
        return 'replaced';
      },
      send: async (text, isHere) => {
        if (!isHere()) return 'failed';
        if (sendResult === 'sent') sent.push(text);
        return sendResult;
      },
    },
    isOn: () => isOn,
    ask: async (text) => {
      asked.push(text);
      await Promise.resolve();
      whileAsking();
      return answer(text);
    },
    note: (id, text) => notes.push([id, text]),
  });
  answerer.scan(); // The first look: everything on screen is history.
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
async function arrive(id: string, message: FakeMessage = { text: QUESTION, sender: CONTEST_BOT_ID }) {
  messages.set(id, message);
  answerer.scan();
  await settle();
}

test('answers a new question', async () => {
  await arrive('102');
  expect(asked).toEqual([QUESTION]);
  expect(filled).toEqual(['OFTEN']);
  expect(sent).toEqual(['OFTEN']);
  expect(notes).toEqual([['102', 'Dragoman cevap verdi: OFTEN']]);
});

test('answers no history', async () => {
  answerer.scan();
  await settle();
  expect(asked).toEqual([]);
  // Many messages at once are history that was loaded, not messages that arrived.
  for (let id = 102; id <= 113; id++) messages.set(String(id), { text: QUESTION, sender: CONTEST_BOT_ID });
  answerer.scan();
  await settle();
  expect(asked).toEqual([]);
});

test('answers each question once', async () => {
  await arrive('102');
  answerer.scan();
  await settle();
  expect(asked).toHaveLength(1);
});

test('ignores other senders, the owner and messages without text', async () => {
  await arrive('102', { text: QUESTION, sender: '8024636550' });
  await arrive('103', { text: QUESTION, sender: CONTEST_BOT_ID, own: true });
  await arrive('104', { text: null, sender: CONTEST_BOT_ID });
  expect(asked).toEqual([]);
});

test('does nothing when switched off', async () => {
  isOn = false;
  await arrive('102');
  expect(asked).toEqual([]);
});

test('a question that came while switched off is not answered when it is turned on', async () => {
  isOn = false;
  await arrive('102');
  isOn = true;
  answerer.scan();
  await settle();
  expect(asked).toEqual([]);
});

test('does nothing in another chat', async () => {
  chat = '-100999';
  answerer.scan();
  await arrive('102');
  expect(asked).toEqual([]);
});

test('notes nothing for a message without a question', async () => {
  answer = () => contest(null);
  await arrive('102', { text: 'BROWN solved it!', sender: CONTEST_BOT_ID });
  expect(asked).toHaveLength(1);
  expect(filled).toEqual([]);
  expect(notes).toEqual([]);
});

test('blocks an answer that does not use the letters', async () => {
  answer = () => contest('FONT', 'OTENF');
  await arrive('102');
  expect(sent).toEqual([]);
  expect(notes).toEqual([['102', 'Yarışma: cevap gönderilmedi (FONT harflere uymuyor)']]);
});

test('blocks a long answer', async () => {
  answer = () => contest('x'.repeat(61));
  await arrive('102');
  expect(sent).toEqual([]);
  expect(notes).toEqual([['102', 'Yarışma: cevap gönderilmedi (cevap çok uzun)']]);
});

test('skips a question the bot moved past', async () => {
  whileAsking = () => messages.set('103', { text: 'BROWN solved it!', sender: CONTEST_BOT_ID });
  await arrive('102');
  expect(sent).toEqual([]);
  expect(notes).toEqual([['102', 'Yarışma: cevap gönderilmedi (bot yeni bir mesaj attı)']]);
});

test('a message of another player meanwhile does not stop the answer', async () => {
  whileAsking = () => messages.set('103', { text: 'often?', sender: '42' });
  await arrive('102');
  expect(sent).toEqual(['OFTEN']);
});

test('leaves a filled box alone', async () => {
  box = 'merhaba';
  await arrive('102');
  expect(filled).toEqual([]);
  expect(notes).toEqual([['102', 'Yarışma: cevap gönderilmedi (kutuda yazınız vardı)']]);
});

test('sends nothing after leaving the group', async () => {
  whileAsking = () => { chat = '-100999'; };
  await arrive('102');
  expect(filled).toEqual([]);
  expect(notes).toEqual([]);
});

test('sends nothing when switched off while asking', async () => {
  whileAsking = () => { isOn = false; };
  await arrive('102');
  expect(filled).toEqual([]);
});

test('notes a host error', async () => {
  answer = () => ({ id: 'r', type: 'error', code: 'TIMEOUT', message: 'slow' });
  await arrive('102');
  expect(notes).toEqual([['102', 'Yarışma: cevap alınamadı (Çeviri çok uzun sürdü.)']]);
});

test('notes a failed send', async () => {
  sendResult = 'failed';
  await arrive('102');
  expect(notes).toEqual([['102', 'Yarışma: cevap gönderilemedi']]);
});

test('the letters of an answer are compared without case, spaces or marks', () => {
  expect(usesLetters('OFTEN', 'OTENF')).toBe(true);
  expect(usesLetters('often', 'O T E N F')).toBe(true);
  expect(usesLetters('FONT', 'OTENF')).toBe(false);
  expect(usesLetters('OFTENN', 'OTENF')).toBe(false);
});
