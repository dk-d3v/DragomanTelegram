/** Telegram builds a chat in steps, so a part may be missing for a moment. */
const PATIENCE_MS = 3000;

/** Watches whether the parts of the page this extension needs are there. */
export class PageCheck {
  readonly #missing: () => string[];
  readonly #onChange: (problem: string[] | null) => void;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The missing parts, or null while the page is in order. */
  problem: string[] | null = null;

  constructor(missing: () => string[], onChange: (problem: string[] | null) => void) {
    this.#missing = missing;
    this.#onChange = onChange;
  }

  /** To be called after every change of the page. */
  scan(): void {
    if (this.#missing().length === 0) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
      if (this.problem) this.#set(null);
    } else if (!this.problem) {
      this.#timer ??= setTimeout(() => {
        this.#timer = undefined;
        const missing = this.#missing();
        if (missing.length > 0) this.#set(missing);
      }, PATIENCE_MS);
    }
  }

  #set(problem: string[] | null): void {
    this.problem = problem;
    this.#onChange(problem);
  }
}
