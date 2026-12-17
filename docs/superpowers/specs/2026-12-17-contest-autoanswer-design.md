# Contest auto-answer — design

## Intent

In one Telegram group, "International Friendship Chat (IFC) | English Group",
a bot named "Scramble Word Bot" posts quiz questions (for example
"Word: OTENF", answer "OFTEN"); the first player to answer in the chat wins
points. The owner wants Dragoman to notice each new question from that bot,
have Claude answer it, and send the answer to the group without the owner
pressing Enter.

## Goals

- Answer each new question of that bot in that group, once, as fast as the
  native host allows.
- Send the answer automatically.

## Non-goals

- Any other group or any other bot. The group id and the bot's peer id are
  fixed in code, read from the live page.
- Winning every round: other players can be faster.

## Anti-goals (a failure even if it works)

- A wrong or odd message reaches the group: an answer to a non-question,
  commentary, or several answers to one question.
- The owner's own half-written text in the box is overwritten or sent.
- Answers to old questions when the chat is opened or scrolled.

## Constraints

- The extension so far sends nothing without the owner's Enter; this is the
  only automatic send, and it is limited to the one group and the one bot.
- Plain TypeScript, no new runtime dependency, no word list (the owner ruled
  that out).
- Interface text in Turkish.

## Approaches

- A: treat only messages with a "Word: X" line as questions, send Claude the
  letters, check the answer's letters locally. Fastest and safest, breaks if
  the bot changes its format.
- B: send every new message of the bot to Claude; Claude decides whether it
  is a question and gives the answer. Survives format changes; one Claude
  call per bot message and a wider chance of a wrong send.

**The owner chose B.**

## Design (B)

1. **Detection.** In the fixed group, a message that arrives while the page
   is open (not one already present when the chat is drawn) and whose sender
   is the fixed bot peer id is a candidate. Each message id is handled once.
2. **Asking.** The content script sends a new request type, `contest`, to the
   service worker and the native host, carrying the message text. The host
   uses a separate short system prompt: the text comes from a quiz bot in a
   group chat; if it asks something players answer by writing in the chat,
   reply with the answer only, as a player would type it; otherwise reply
   that there is nothing to answer. The answer is JSON:
   `{ "answer": string | null, "letters": string | null }`, where `letters`
   is set when the question is a scrambled word.
3. **Checks before sending** (each failure skips the question, with a note):
   - `answer` is null → nothing to answer (no note; most bot messages are
     not questions).
   - `letters` is set and the answer is not an exact rearrangement of them
     (case and spaces ignored) → skipped. *(My call: a cheap check that keeps
     B's flexibility and blocks the commonest wrong answer.)*
   - the answer is longer than one line or 60 characters → skipped.
   - the bot posted a newer message since the question → skipped.
   - the message box holds text → skipped, the owner's text stays.
   - the chat on screen is no longer that group → skipped.
4. **Sending.** The answer is put in the box as it is (no Turkish→English
   translation) and the send button is clicked, through the same box and
   button code the Enter path uses.
5. **Showing.** Under the sent answer: "Dragoman yarışmaya cevap verdi". Under
   a skipped question: a short note with the reason, for example
   "Yarışma: cevap gönderilmedi (kutuda yazın vardı)".
6. **Switch.** The options page gets one checkbox, "Yarışma botuna otomatik
   cevap ver", off by default. Off means steps 1–5 do nothing.
7. **Model.** The model chosen for translation on the options page, so the
   owner has one setting. *(The owner decided this; Haiku was proposed for
   speed and set aside.)*

## Left to the builder

- Where the new code lives (a new module next to `incoming-translator.ts`),
  how `contest` fits the message protocol and the host's worker queue
  (contest requests should not wait behind translation requests).
- Reading the group id, the bot's peer id and the bot message's structure
  from the live page before writing code that depends on them, and recording
  them in `docs/system-design.md`.
- Unit tests with the fake `claude`; a live check with the switch on, which
  sends in the group and so needs the owner's agreement at that time.
