import { describe, expect, test } from 'vitest';
import { hideMentions, MentionMask, shown, type BoxPart } from '../extension/src/mentions.ts';

const ann = { name: '@Ann Lee' };
const bob = { name: '@Bob' };

test('the translator sees a number instead of the name of a mentioned member', () => {
  expect(hideMentions([ann, ' pastayı getir, ', bob, ' sen içecek al']).text).toBe('@member1 pastayı getir, @member2 sen içecek al');
});

test('mentions come back at their new places', () => {
  const { restore } = hideMentions([ann, ' ve ', bob, ' gelsin']);
  const parts = restore("Let @member2 and @member1's friend come")!;
  expect(shown(parts)).toBe("Let @Bob and @Ann Lee's friend come");
  expect(parts.filter((part) => typeof part !== 'string')).toEqual([bob, ann]);
});

test('a text without mentions stays as it is', () => {
  const { text, restore } = hideMentions(['Merhaba @Sam']);
  expect(text).toBe('Merhaba @Sam');
  expect(shown(restore('Hello @Sam')!)).toBe('Hello @Sam');
});

test.each([
  ['is missing', 'Bring the cake'],
  ['is written twice', '@member1 and @member1'],
  ['has another number', '@member12 bring the cake'],
])('there is no result when a mention %s', (_name, translation) => {
  expect(hideMentions([ann, ' pastayı getir']).restore(translation)).toBeNull();
});

test('a typed text that looks like a placeholder is not taken for a mention', () => {
  const parts: BoxPart[] = ['@member1 ', ann];
  const { text, restore } = hideMentions(parts);
  expect(text).toBe('@member1 @member2');
  expect(shown(restore('@member2 @member1')!)).toBe('@Ann Lee @member1');
});

describe('masking names in a request', () => {
  test('mentioned names and @user names become numbers, the same name always the same number', () => {
    const mask = new MentionMask();
    expect(mask.hide('Ask Ann Lee and @bob_k, then Ann Lee again', ['Ann Lee'])).toBe('Ask @member1 and @member2, then @member1 again');
    expect(mask.hide('@bob_k said hi', [])).toBe('@member2 said hi');
    expect(mask.show('@member2 and @member1 agree')).toBe('@bob_k and Ann Lee agree');
  });

  test('numbers already used in the box are skipped, and placeholders are not taken for names', () => {
    const mask = new MentionMask(2);
    expect(mask.hide('@member1 met @deniz_haber', [])).toBe('@member1 met @member3');
  });

  test('short words after "@" and e-mail addresses are left alone', () => {
    const mask = new MentionMask();
    expect(mask.hide('meet @ 5, mail me@example.com, @abc', [])).toBe('meet @ 5, mail me@example.com, @abc');
  });
});
