import {
  loadAssignments, loadSettings, MIXED_PROMPT, problemsIn, saveSettings,
  type Language, type Settings, type StorageArea,
} from './settings.ts';

const NAME = '.language-name';
const MIXED = 'input.mixed';

/** Runs the options page. Changes take effect only with "Kaydet". */
export async function openOptions(document: Document, storage: StorageArea): Promise<void> {
  const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const form = $<HTMLFormElement>('form');
  const list = $('#languages');
  const context = $<HTMLInputElement>('#context');
  const contest = $<HTMLInputElement>('#contest');
  const saveBar = $('.save');
  const status = $('[role=status]');
  let stored = await loadSettings(storage);

  function show(settings: Settings): void {
    list.replaceChildren(...settings.languages.map(languageRow));
    for (const radio of form.querySelectorAll<HTMLInputElement>('input[name=model]')) radio.checked = radio.value === settings.model;
    context.value = String(settings.contextSize);
    contest.checked = settings.contestAnswers;
    showProblems([]);
    update();
  }

  function read(): Settings {
    return {
      model: form.querySelector<HTMLInputElement>('input[name=model]:checked')!.value as Settings['model'],
      contextSize: context.value.trim() === '' ? NaN : Number(context.value),
      languages: [...list.querySelectorAll<HTMLElement>('.language')].map((row) => ({
        id: row.dataset.id!,
        name: row.querySelector<HTMLInputElement>(NAME)!.value.trim(),
        prompt: row.querySelector('textarea')!.value.trim(),
        mixed: row.querySelector<HTMLInputElement>(MIXED)!.checked,
      })),
      contestAnswers: contest.checked,
    };
  }

  const isChanged = () => JSON.stringify(read()) !== JSON.stringify(stored);

  function update(): void {
    saveBar.hidden = !isChanged();
  }

  function languageRow(language: Language): HTMLElement {
    const row = document.createElement('div');
    row.className = 'language';
    row.dataset.id = language.id;
    row.setAttribute('role', 'group');
    const nameId = `name-${language.id}`;
    const promptId = `prompt-${language.id}`;

    const name = document.createElement('input');
    name.id = nameId;
    name.className = 'language-name';
    name.value = language.name;
    name.maxLength = 40;
    name.autocomplete = 'off';
    name.setAttribute('aria-describedby', `${nameId}-problem`);
    const problem = document.createElement('p');
    problem.id = `${nameId}-problem`;
    problem.className = 'problem';
    const prompt = document.createElement('textarea');
    prompt.id = promptId;
    prompt.value = language.prompt;
    prompt.rows = 6;

    // The pair of languages, which the prompt serves in both directions.
    const pair = document.createElement('p');
    pair.className = 'pair';
    pair.setAttribute('aria-hidden', 'true');
    pair.textContent = 'Türkçe ⇄';
    const naming = document.createElement('div');
    naming.className = 'naming';
    naming.append(pair, label(nameId, 'Dilin adı'), name, problem, ...mixedSwitch(language, prompt), deletion(row, language.id));
    const guiding = document.createElement('div');
    guiding.className = 'guiding';
    guiding.append(label(promptId, 'Nasıl çevrilsin?'), prompt);
    const setGroupName = () => row.setAttribute('aria-label', name.value || 'Yeni dil');
    name.addEventListener('input', setGroupName);
    setGroupName();
    row.append(naming, guiding);
    return row;
  }

  /**
   * Marks the language for a group whose members write in several languages (ADR-0011). The
   * built-in prompt for such a group goes into an empty prompt at once, and is offered with a
   * button where the owner's own prompt stands; the owner's text is never overwritten unasked.
   */
  function mixedSwitch(language: Language, prompt: HTMLTextAreaElement): HTMLElement[] {
    const id = `mixed-${language.id}`;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = id;
    box.className = 'mixed';
    box.checked = language.mixed;
    box.setAttribute('aria-describedby', `${id}-help`);
    const text = document.createElement('span');
    text.textContent = 'Karma grup';
    const wrapper = document.createElement('label');
    wrapper.className = 'switch';
    wrapper.append(box, text);
    const help = document.createElement('p');
    help.id = `${id}-help`;
    help.className = 'help mixed-help';
    help.textContent = 'Üyeleri farklı dillerde yazan gruplar için: yazdığınızın hangi dile çevrileceğini talimatınız seçer.';

    const isBuiltIn = () => prompt.value.trim() === MIXED_PROMPT;
    const load = button('Hazır talimatı yaz', () => {
      prompt.value = MIXED_PROMPT;
      prompt.focus();
      status.textContent = 'Hazır karma grup talimatı yazıldı. Geri almak için “Geri al”.';
      refresh();
      update();
    });
    load.className = 'quiet load-prompt';
    const refresh = () => { load.hidden = !box.checked || isBuiltIn(); };
    // Only text that the mark itself put in is taken away with the mark.
    let isFilledByMark = false;
    box.addEventListener('change', () => {
      if (box.checked && prompt.value.trim() === '') {
        prompt.value = MIXED_PROMPT;
        isFilledByMark = true;
        status.textContent = 'Hazır karma grup talimatı yazıldı; kaydetmeden önce değiştirebilirsiniz.';
      } else if (!box.checked && isFilledByMark && isBuiltIn()) {
        prompt.value = '';
        isFilledByMark = false;
      }
      refresh();
      update();
    });
    prompt.addEventListener('input', refresh);
    refresh();
    return [wrapper, help, load];
  }

  function label(target: string, text: string): HTMLLabelElement {
    const element = document.createElement('label');
    element.htmlFor = target;
    element.textContent = text;
    return element;
  }

  function button(text: string, onClick: () => void): HTMLButtonElement {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.addEventListener('click', onClick);
    return element;
  }

  /** Deleting a language switches translation off in its chats, so it asks first. */
  function deletion(row: HTMLElement, id: string): HTMLElement {
    const place = document.createElement('div');
    place.className = 'delete';
    const ask = button('Dili sil', async () => {
      const used = [...(await loadAssignments(storage)).values()].filter((chat) => chat.languageId === id).length;
      question.textContent = used > 0 ? `${used} sohbette seçili. Silerseniz o sohbetlerde çeviri kapanır.` : 'Bu dil silinsin mi?';
      place.replaceChildren(question, yes, no);
      no.focus();
    });
    const question = document.createElement('p');
    const yes = button('Evet, sil', () => {
      const next = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector<HTMLElement>(NAME) ?? $('#add');
      row.remove();
      next.focus();
      update();
    });
    const no = button('Vazgeç', () => {
      place.replaceChildren(ask);
      ask.focus();
    });
    place.append(ask);
    return place;
  }

  function showProblems(problems: ReturnType<typeof problemsIn>): void {
    const fields: [string, HTMLInputElement][] = [
      ...[...list.querySelectorAll<HTMLElement>('.language')].map((row): [string, HTMLInputElement] => [`name:${row.dataset.id}`, row.querySelector<HTMLInputElement>(NAME)!]),
      ['context', context],
    ];
    let first: HTMLInputElement | null = null;
    for (const [field, input] of fields) {
      const problem = problems.find((p) => p.field === field);
      if (problem) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      document.getElementById(input.id + '-problem')!.textContent = problem?.text ?? '';
      if (problem) first ??= input;
    }
    first?.focus();
  }

  form.addEventListener('input', () => {
    status.textContent = '';
    update();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const settings = read();
    const problems = problemsIn(settings);
    showProblems(problems);
    if (problems.length > 0) return;
    try {
      await saveSettings(storage, settings);
      stored = settings;
      status.textContent = 'Kaydedildi.';
    } catch {
      status.textContent = 'Kaydedilemedi. Sayfayı yenilemeden tekrar deneyin.';
    }
    update();
  });
  $('#add').addEventListener('click', () => {
    const row = languageRow({ id: crypto.randomUUID(), name: '', prompt: '', mixed: false });
    list.append(row);
    row.querySelector<HTMLInputElement>(NAME)!.focus();
    update();
  });
  $('#undo').addEventListener('click', () => {
    show(stored);
    list.querySelector<HTMLInputElement>(NAME)?.focus();
  });
  document.defaultView!.addEventListener('beforeunload', (event) => {
    if (isChanged()) event.preventDefault();
  });

  show(stored);
}
