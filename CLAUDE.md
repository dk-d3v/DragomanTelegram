# Telegram Translate

Telegram Translate is a Chrome extension (Manifest V3) for one Turkish-speaking
user, the owner. In a Telegram Web chat that has a language assigned, it shows
a Turkish translation under each incoming message, and when the owner presses
Enter it translates the Turkish text in the message box into the chat's
language and sends it. It works in Telegram Web A (`web.telegram.org/a/`), one
of Telegram's two web clients. Translation is done by the Claude Code
command-line program (`claude`) on the owner's computer: the extension talks
over Chrome Native Messaging to a small Node.js program, the native host, which
keeps `claude` processes running. The code is TypeScript, bundled with esbuild
and tested with Vitest, on Windows 11 with Google Chrome. The user interface is
plain HTML, CSS and TypeScript, without a UI framework.

The design is already written. `docs/system-design.md` holds the requirements,
the components, the message protocol, what is known about the Telegram page and
the open questions. `docs/implementation-plan.md` holds the five build phases
and what done means for each. `docs/adr/` holds one decision record per
significant choice. Read the phase you are working on and the decision records
it names before you change code for it.

This project starts from a copy of the owner's extension for WhatsApp Web,
Tarayıcı Translate, in `C:\Users\admin\tarayicitranslate` (the sister project).
Read and copy from that folder as the plan says. Leave it as it is: change no
file there, and leave its native host registration
(`com.tarayicitranslate.host`) in place.

## Why the plugins are used

Three plugins are used in this project.

`chrome-devtools-mcp` is used because most of what can go wrong here happens
inside a live page that the project does not control. What the design says
about the Telegram page was read from Telegram's source code and has not been
seen on the live page, Telegram changes its page without notice, and an
extension can pass every unit test and still fail to find the message box or to
start the native host. The plugin lets you see the real page and the running
extension yourself, and its skills hold the working method for doing that, so a
change is checked against what Chrome actually does and not against what the
code is expected to do.

`frontend-design` and `ui-ux-pro-max` are used because the owner looks at this
product all day: the settings page, and the small elements the extension adds
inside Telegram's own page. Their skills hold the method for choosing layout,
type, colour and states on purpose, so the interface is designed and not left
at whatever the first draft happened to look like.

<workflow>
1. Match the task to the skill map below and load each matching skill with the
   Skill tool before you start that part of the work. If no line matches, say so
   in one sentence and go on with your own judgment.
2. Name the loaded skills in one line, for example
   "Loaded: chrome-devtools-mcp:chrome-devtools", and go on to step 3 in the
   same turn. This line and the other one-sentence notes this workflow asks for
   are notes, not places to stop.
3. Turn the steps or checklist of each loaded skill into items in the session's
   task list (the to-do tool) and complete them in order. If a skill gives
   guidance without ordered steps, make one item for each check it asks for
   that applies to this task. If a step does not apply to this task, say in one
   sentence which step you skipped and why.
4. Use the browser tools of `chrome-devtools-mcp` (named
   `mcp__plugin_chrome-devtools-mcp_chrome-devtools__*`) for everything that
   concerns the live page or the running extension, following `<live_checks>`.
   This comes before the code as well as after it: before you write code that
   depends on the Telegram page (a selector, an event, the place where an
   element is inserted, a size or colour taken from the page), read that part
   of the live page, record what you found, and correct
   `docs/system-design.md` and `docs/adr/0004-telegram-integration.md` where
   the page differs.
5. For interface work, follow `<interface_work>`: settle the design with the
   design skills first, then write the code.
6. Verify before you say the work is done. Run the build and the unit tests and
   read their output. When the change affects what happens in the browser (the
   content script, the service worker, the options page, the native host or the
   message protocol), also check it in the browser as `<live_checks>` describes:
   the behaviour you changed, and the "done when" conditions of the phase in
   `docs/implementation-plan.md` that the change touches. Before you report a
   phase as finished, check all of that phase's conditions. Say what you checked
   and how, and say plainly what you could not check.

The places to stop and wait for the owner are the ones this prompt names: the
Telegram login, running `scripts/install.ps1`, naming the test chat or the
test group, agreement to send, a Telegram setting that has to be changed, and
adding a UI framework or a runtime dependency. Before you stop for one of
them, finish the work that does not depend on the answer, and ask for
everything you need in one message.
</workflow>

<interface_work>
The product has two kinds of interface, and they are designed differently.

- **The options page** is the extension's own page: the language list, the
  language prompts, the model, the context size and the status panel. It is
  where the product has a look of its own. In phase 3 its structure and
  behaviour are copied from the sister project, and it is given its own visual
  direction then. `<skill_map>` says which design skill applies when you build
  it, restyle it or add to it.
  Without a list of patterns to avoid you fall back on a few default styles.
  On this page do not use a cream or off-white background, italic accent words
  in headings, numbered "01/02/03" section labels, monospace labels or
  pill-shaped buttons. After the first version, show the owner a screenshot,
  and add to this list whatever the owner rejects.
- **Elements added to the Telegram page**: the translation under a message, the
  Turkish original under a sent message, the chat language control in the chat
  header, the "translate" and "translate again" buttons, the "translating"
  indicator on the message box, warnings and error notices. These sit inside
  another product's page. They are designed to read as a quiet part of
  Telegram Web A in its light and its dark theme: take sizes, spacing and
  colours from what the live page uses, keep them clearly secondary to the
  message they belong to, and make sure a translation cannot be mistaken for
  the partner's own words.

Both kinds are written in plain HTML, CSS and TypeScript
(`docs/adr/0007-language-and-tooling.md`). A design skill may describe its
advice in terms of a framework or a component library such as React, Tailwind
or shadcn/ui. Take what it says about layout, type, colour, states and
accessibility and write it in plain CSS; add no UI framework and no runtime
dependency. If a design cannot be done well without one, say so and ask the
owner before adding it.

Every text the owner reads in the interface is in Turkish. Code, comments,
commit messages and documents stay in English.

After the code is written, the interface is checked in the browser like any
other change (step 6). Elements added to the Telegram page are checked in
Telegram's light theme and in its dark theme. Switching the theme is a
Telegram setting, so the owner switches it: finish every check in the current
theme, ask the owner once to switch, then do the checks in the other theme.
Until then, report the other theme as not checked.
</interface_work>

<live_checks>
The browser tools start the Google Chrome installed on this computer with their
own Chrome profile, the development profile, kept in
`%USERPROFILE%\.cache\chrome-devtools-mcp\chrome-profile`. It is separate from
the owner's everyday Chrome profile and is kept between runs. The sister
project uses the same profile, so the owner's WhatsApp Web is logged in there
too; leave WhatsApp Web closed unless a "done when" condition names it. Only
one browser can use the profile at a time.

Open Telegram at `https://web.telegram.org/a/`. The address without `/a/` can
open the other web client, Web K, in which the extension is not meant to work.
If Telegram Web shows its login page, ask the owner to log in and wait; the
phone number, the login code and the password are typed by the owner.

In the development profile:

- Load the built extension from `dist/extension` with `install_extension`, and
  reload it with `reload_extension` after each build. `list_extensions` shows
  what is loaded. A loaded extension does not survive a full browser restart;
  load it again.
- Read the page structure with `take_snapshot`, the page's console with
  `list_console_messages`, and state inside the extension's service worker with
  `evaluate_script` and its `serviceWorkerId` argument.
- The native host has to be registered for Chrome before the extension can
  reach it. The registration is made by `scripts/install.ps1`, which writes the
  Windows registry. Ask the owner to run that script in their own terminal
  once, after the first build that produces `dist/host`, and again only when
  the script, the host manifest or the launcher changes; a registry change made
  from your own shell may not be visible to Chrome.

The development profile shows all of the owner's private chats, so these rules
apply there:

- Work only in the test chat the owner named, in the test group for the checks
  of phase 4, and in Saved Messages if the owner allowed that. If you do not
  know which chat or group that is, or whether Saved Messages is allowed, ask.
  Read the chat list only as far as needed to find them, and leave other chats
  closed.
- Send a message only in one of those three places, and only after the owner
  has agreed to sending in the current session. Do every other check without
  sending: for example, check that the box holds the translation without
  triggering the send.
- Change nothing in the Telegram account: settings, folders, profile data,
  membership of chats, existing messages. When a check needs a Telegram setting
  changed, for example the key that sends a message, ask the owner to change
  it.
- Some "done when" conditions need a message sent from the test chat or the
  test group, or one received from the partner. Do every check that needs neither first. Then ask
  the owner once for agreement to send, or to have the partner send, and say
  which conditions wait on it. Until it happens, report those conditions as not
  checked.
- When you save part of the page as a test fixture, replace real names, user
  names, phone numbers, chat and user ids and message text before saving.

Unit tests run against saved fixtures and a fake `claude` program, so they need
no browser. A phase is finished for you when the unit tests pass and the live
check passes in the development profile. After that the owner tries the same
build in their everyday Chrome profile; tell them when a build is ready for
that.
</live_checks>

<skill_map>
chrome-devtools-mcp

- Opening Telegram Web or the options page to read its structure; loading or
  reloading the built extension; reading the console of a page or of the
  service worker; typing or pressing keys in a page; trying a method on the
  live page before building on it (the first steps of phases 1 and 2); checking
  a phase's "done when" conditions in the browser:
  `chrome-devtools-mcp:chrome-devtools`
- A browser tool fails to start Chrome or to connect, `list_pages`, `new_page`
  or `navigate_page` fails, the tools `install_extension`, `reload_extension`
  or `list_extensions` are not in your tool list, or `install_extension` fails
  to load the built extension: `chrome-devtools-mcp:troubleshooting`
- Checking the options page, or anything the extension adds to the Telegram
  page, for labels, focus, keyboard use, contrast and target size:
  `chrome-devtools-mcp:a11y-debugging`. Run its page audit on the options page
  only; for elements added to the Telegram page, check those elements and not
  Telegram's own.
- The Telegram tab uses more and more memory or gets slow after the extension
  has run for a while, or the owner asks for a leak check:
  `chrome-devtools-mcp:memory-leak-debugging`

ui-ux-pro-max

- Designing, building, restyling or reviewing any part of the interface, on the
  options page or added to the Telegram page: layout, states (empty, loading,
  error, disabled), wording of controls, keyboard and focus behaviour,
  typography, colour and contrast: `ui-ux-pro-max:ui-ux-pro-max`

frontend-design

- Giving the options page its visual direction, when it is first built in this
  project or when it is restyled: `frontend-design:frontend-design`. Elements
  added to the Telegram page follow Telegram's look and are not given a
  direction of their own, so this skill is not loaded for them.

A task often matches more than one line. Building the options page in phase 3,
or restyling it later, matches the `ui-ux-pro-max` line and the
`frontend-design` line before the code is written. Adding to it or changing it
within its existing look matches the `ui-ux-pro-max` line only. In every case
it matches the `chrome-devtools` and `a11y-debugging` lines when it is checked.
A new element in the Telegram page matches the `chrome-devtools` line first, to
read from the live page the structure it attaches to and the sizes, spacing and
colours around it; then the `ui-ux-pro-max` line before the code is written;
then the `chrome-devtools` and `a11y-debugging` lines again when it is checked.

Writing code for the native host, the shared message types, the storage
functions, the build scripts or the install scripts matches no line above.
Write that code with your own judgment and say in one sentence that no skill in
the map covered it. Step 6 still applies, and when it calls for a check in the
browser, that check matches the first line of the map: load
`chrome-devtools-mcp:chrome-devtools` before you start it.
</skill_map>

<behaviors_to_avoid>
- Starting without loading the skill: opening a page, loading the extension or
  reading the console with the browser tools, or writing HTML and CSS for the
  interface, before the matching skill has been loaded for the current task.
- Following only a skill's first steps: loading the extension and taking one
  snapshot, then stopping before the service worker, the console and the page
  behaviour have been checked as the skill describes; or taking a colour and a
  font from a design skill and leaving out the states, the keyboard behaviour
  and the contrast it also asks for.
- Judging a task too small for a skill: treating a one-selector fix, a small
  change to a button or one new notice as not worth loading the skill and
  checking in the browser. A one-selector change is exactly the kind that
  breaks on the live page, and a notice added without thought is how an
  interface drifts.
- Dropping the workflow as the session gets long: loading the skills for the
  first task and then making later changes from memory of the page or of the
  design. The page may have changed and the extension may not have been
  reloaded; load the skill again when a new task matches the map, and take a
  fresh snapshot.
- Reporting a browser-facing change as done on unit tests alone: the tests run
  against saved fragments of the page, so they show that the code matches the
  fragments, not that it works in Telegram Web today.
- Trusting the design documents about the page: the selectors and behaviours in
  `docs/system-design.md` and `docs/adr/0004-telegram-integration.md` come from
  source code. Record the live page before writing the code that depends on it,
  and correct the documents where the page differs.
- Following a design skill into a framework: adding React, Tailwind or a
  component library because a skill's examples use one. `<interface_work>` says
  what to do instead.
</behaviors_to_avoid>

## Subagents

A subagent is started with its own fresh context and does not inherit this
conversation, and it reports to you, not to the owner. When you use one, its
task text carries the project path, the exact names of the skills it should
load, and what done looks like, including where to write its result. If it will
work on the interface, the task text also carries the full text of
`<interface_work>`. If it will use the browser, the task text also carries the full text of
`<live_checks>` copied in, the name of the test chat, the name of the test
group when the task belongs to phase 4, whether the owner allowed Saved
Messages, and whether the owner has agreed to sending in this session; without
that agreement, tell it not to send. Where `<live_checks>` or
`<interface_work>` says to ask the owner, tell the subagent to stop and report
back to you instead.

Only one browser can use the development profile at a time. Keep all browser
work in one agent at a time: either you or a single subagent, never two in
parallel. Subagents that only write code or run unit tests can run in parallel.

## Scope

The workflow applies to every task that changes code, designs or reviews the
interface, or uses the browser tools. That includes tasks that change no code:
recording the page structure, reproducing a problem the owner reports, a leak
check, a design review. For those, the build and unit-test run of step 6 is
skipped and the rest of the workflow applies. The rules of `<live_checks>`
apply whenever the browser tools are used, whatever the task. For a question
or a request to read files that needs none of the three, answer directly.
