/** Telegram builds a chat in steps, so a part may be missing for a moment. */
const PATIENCE_MS = 3000;

/** Watches whether the parts of the page this extension needs are there. */
export class PageCheck {
  readonly #missing: () => string[] | null;
  readonly #onChange: (problem: string[] | null) => void;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The missing parts, or null while the page is in order. */
  problem: string[] | null = null;

  /** `missing` gives null when it did not look, as in a chat that is not translated; that changes nothing. */
  constructor(missing: () => string[] | null, onChange: (problem: string[] | null) => void) {
    this.#missing = missing;
    this.#onChange = onChange;
  }

  /** To be called after every change of the page. */
  scan(): void {
    const missing = this.#missing();
    if (missing === null) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    } else if (missing.length === 0) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
      if (this.problem) this.#set(null);
    } else if (this.problem) {
      // A problem that stands is told again only when other parts go missing.
      if (missing.join() !== this.problem.join()) this.#set(missing);
    } else {
      this.#timer ??= setTimeout(() => {
        this.#timer = undefined;
        const later = this.#missing();
        if (later?.length) this.#set(later);
      }, PATIENCE_MS);
    }
  }

  #set(problem: string[] | null): void {
    this.problem = problem;
    this.#onChange(problem);
  }
}
