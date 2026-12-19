// Stands in for the `claude` program. The text of the first item selects the behaviour.
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const dir = process.env.FAKE_CLAUDE_DIR;

if (args[0] === '--version') {
  console.log('9.9.9 (Claude Code)');
  process.exit(0);
}
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true }));
  process.exit(0);
}

// A real claude process needs time before it can answer.
const readyAt = Date.now() + Number(process.env.FAKE_START_DELAY_MS ?? 0);
appendFileSync(join(dir, 'starts.jsonl'), JSON.stringify({ args, env: Object.keys(process.env) }) + '\n');
const emit = (message) => process.stdout.write(JSON.stringify(message) + '\n');
const result = (text, isError = false) => emit({ type: 'result', subtype: 'success', is_error: isError, result: text });

// A real translation never repeats a text of several words; the host rejects one that does.
const translated = (text) => (/[\s_]/.test(text) ? [...text].reverse().join('') : text);

createInterface({ input: process.stdin }).on('line', (line) => setTimeout(() => {
  const content = JSON.parse(line).message.content;
  // A translation request comes in three lines of JSON around the two <chat_text> tags.
  const request = content.includes('\n<chat_text id=')
    ? Object.assign({}, ...content.split('\n').filter((_, index) => index % 2 === 0).map((part) => JSON.parse(part)))
    : JSON.parse(content);
  // A contest post carries a message instead of items.
  const isContest = request.message !== undefined;
  const text = isContest ? request.message : request.items[0].text;
  emit({ type: 'system', subtype: 'init' });
  const good = isContest
    ? JSON.stringify(/Word:/.test(text) ? { answer: 'OFTEN', letters: 'OTENF' } : { answer: null, letters: null })
    : JSON.stringify({ items: request.items.map((i) => ({ key: i.key, text: `[${request.translateInto === 'Türkçe' ? 'toOwner' : 'toPartner'}] ${translated(i.text)}` })) });

  if (text === 'CRASH') process.exit(3);
  if (text === 'HANG') return;
  if (text === 'GARBAGE') return result('Sure! Here is the translation.');
  if (text === 'LIMIT') return result("You've hit your session limit · resets 6pm", true);
  if (text === 'NOLOGIN') return result('Not logged in · Please run /login', true);
  if (text === 'GARBAGE_ONCE' || text === 'CRASH_ONCE') {
    const marker = join(dir, text);
    if (!existsSync(marker)) {
      writeFileSync(marker, '');
      if (text === 'CRASH_ONCE') process.exit(3);
      return result('not json');
    }
  }
  result(good);
}, Math.max(0, readyAt - Date.now())));
