// Choosing a face by pressing it (design/copy/card-proof.md, the section on
// your island proof and the faces; #879). Pressing one is choosing it: the
// screen shows it at once, and `card-face` is sent on its own. Nothing here
// draws or waits for an image.
//
//   - Only the face the presses stop at is sent: a press waits QUIET_MS for
//     another one. One request at a time; a face pressed while one is on its
//     way is sent after it. So presses alone never send more than one a
//     QUIET_MS, the 30 a minute the server takes (docs/api/card-proof.md,
//     the limits).
//   - Going on (sharing, common.next) does not wait for the presses to stop:
//     `settle` sends what is left to send and waits until the server has the
//     face shown, so that the link shared has its version.
//   - Not chosen: the card is back to the face the server has, and `notChosen`
//     is told why. The server is asked which that is, as a request that was
//     not answered may have been carried out.
import type { CardFace, CardPage } from "../api.ts";

/** How long the presses must have stopped before the face is sent: one request in this long at most, of the 30 a minute `card-face` takes. */
export const QUIET_MS = 2_000;

/** Why the face pressed is not the card's: the permit is over, or there was none; or the server's code and its request ID. */
export type NotChosen = "expired" | { code: string; requestId: string | null };

export interface FaceChoosingOptions {
  /** The permit of the card proof's answer; null when it had none. */
  permit: string | null;
  /** The version of the card's link preview, from the same answer. */
  version: string | null;
  /** `card-face`: the version of the link preview with the face. */
  choose: (permit: string, code: string) => Promise<string>;
  /** `card-page`: the card as the server has it. */
  cardPage: () => Promise<CardPage>;
  /** The face of a code of the list; null for one it does not have. */
  faceOf: (code: string) => CardFace | null;
  /** The server's code of a failure, and its request ID. */
  failureOf: (e: unknown) => { code: string; requestId: string | null };
}

export class FaceChoosing {
  /** The card's face as the server has it: undefined until `load` is done; null for the one the server draws itself, or when it did not say. */
  current: CardFace | null | undefined = undefined;
  /** The version of the card's link preview with `current`. */
  version: string | null;
  /** The face pressed that the server does not have yet; null when there is none. */
  picked: string | null = null;
  /** What the screen shows changed. The screen that is up sets it, and `notChosen`. */
  changed: () => void = () => undefined;
  notChosen: (why: NotChosen) => void = () => undefined;

  private readonly o: FaceChoosingOptions;
  private permit: string | null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<void> | null = null;
  private failures = 0;

  constructor(o: FaceChoosingOptions) {
    this.o = o;
    this.permit = o.permit;
    this.version = o.version;
  }

  /** The card's face now, asked of the server once, as the screen comes up. */
  async load(): Promise<void> {
    const page = await this.o.cardPage().catch(() => null);
    // A face chosen meanwhile is newer than this answer.
    if (this.current === undefined) this.current = page?.face ?? null;
  }

  /** The code of the face to show: the one pressed, or the card's; null for the one the server draws itself. */
  get shown(): string | null {
    return this.picked ?? this.current?.code ?? null;
  }

  /** The server has the face shown, and `version` is its link preview's. */
  get settled(): boolean {
    return this.picked === null && this.sending === null;
  }

  /** The face `code` pressed: it is the one chosen. */
  pick(code: string): void {
    clearTimeout(this.timer);
    if (this.sending === null && code === this.current?.code) this.picked = null;
    else if (this.permit === null) this.fail("expired");
    else {
      this.picked = code;
      this.wait();
    }
    this.changed();
  }

  /** Sends what is left to send, at once, and waits until the server has the face shown. False when it did not become the card's: `notChosen` was told why. */
  async settle(): Promise<boolean> {
    const before = this.failures;
    while (!this.settled) {
      clearTimeout(this.timer);
      await (this.sending ?? this.send());
    }
    return this.failures === before;
  }

  private wait(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void (this.sending ?? this.send()), QUIET_MS);
  }

  private fail(why: NotChosen): void {
    this.failures++;
    this.picked = null;
    this.notChosen(why);
  }

  private send(): Promise<void> {
    this.sending = this.sendPicked(this.picked!).finally(() => {
      this.sending = null;
      // Pressed while this one was on its way: the card's again, or the next to send.
      if (this.picked !== null && this.picked === this.current?.code) this.picked = null;
      if (this.picked !== null) this.wait();
      this.changed();
    });
    return this.sending;
  }

  private async sendPicked(code: string): Promise<void> {
    try {
      this.version = await this.o.choose(this.permit!, code);
      this.current = this.o.faceOf(code);
    } catch (e) {
      const why = this.o.failureOf(e);
      if (why.code === "permit_expired" || why.code === "permit_unknown") {
        this.permit = null;
        return this.fail("expired");
      }
      const page = await this.o.cardPage().catch(() => null);
      if (page !== null) {
        this.current = page.face;
        this.version = page.cardImageVersion;
      }
      // It was carried out after all, or another was pressed since: nothing to tell.
      if (this.picked === code && this.current?.code !== code) this.fail(why);
    }
  }
}
