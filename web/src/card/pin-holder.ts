/** Keeps a PIN until its deadline on the supplied clock, for one take. */
export class PinHolder {
  #pending: { pin: string; deadline: number } | null = null;
  readonly #clock: () => number;

  constructor(clock: () => number) {
    this.#clock = clock;
  }

  put(pin: string, deadline: number): void {
    this.#pending = { pin, deadline };
  }

  take(): string | null {
    const pending = this.#pending;
    this.clear();
    return pending !== null && this.#clock() < pending.deadline ? pending.pin : null;
  }

  clear(): void {
    this.#pending = null;
  }
}
