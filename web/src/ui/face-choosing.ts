// Choosing a face (design/copy/card-proof.md, the section on your island proof
// and the faces). In the row of your island proof, pressing one is choosing it
// (#879): the screen shows it at once, and `card-face` is sent on its own. On
// the page of faces, pressing one only previews it, and nothing is sent until
// `use` (#1001). Nothing here draws or waits for an image.
//
//   - Only the face the presses stop at is sent: a press waits QUIET_MS for
//     another one. One request at a time; a face pressed while one is on its
//     way is sent after it. So presses alone never send more than one a
//     QUIET_MS, the 30 a minute the server takes (worker/wrangler.jsonc,
//     the limits).
//   - Going on (sharing, common.next) does not wait for the presses to stop:
//     `settle` sends what is left to send and waits until the server has the
//     face shown, so that the link shared has its version.
//   - Leaving the page does not either: `leaving` sends it at once.
//   - Not chosen: the card is back to the face the server has, and `notChosen`
//     is told why. The server is asked which that is, as a request that was
//     not answered may have been carried out; not when the permit is over,
//     as nothing was. While the server does not say either (`unsure`), the
//     card is the last one known, nothing is shared, and `settle` asks again.
import { type CardFace, type CardPage, type FaceItem, type FaceList, type requestFaces, type requestLimitedFaces, ServerError } from "../api.ts";
import { COPY, fill, thousands } from "./copy.ts";

/** How long the presses must have stopped before the face is sent: one request in this long at most, of the 30 a minute `card-face` takes. */
export const QUIET_MS = 2_000;

export interface FaceChoices extends FaceList {
  /** The codes still offered in the public limited list, even if this card cannot choose them. */
  offeredLimited: string[] | null;
}

/** Both lists are public. The ordinal is only used to decide which choices to show. */
export async function loadFaceChoices(
  catalog: { list: () => ReturnType<typeof requestFaces>; limited: () => ReturnType<typeof requestLimitedFaces> },
  ordinal: number | null,
): Promise<FaceChoices> {
  const [regular, limited] = await Promise.all([
    catalog.list(),
    // The route is absent on older servers.
    catalog.limited().catch((e: unknown) => e instanceof ServerError && e.status === 404 ? [] : null),
  ]);
  const offeredLimited = limited?.map((f) => f.code) ?? null;
  if (limited === null || ordinal === null) return { ...regular, offeredLimited };
  const eligible = limited.filter((f) => ordinal <= f.maxOrdinal);
  if (eligible.length === 0) return { ...regular, offeredLimited };
  const codes = eligible.map((f) => f.code);
  const category = { code: "local:limited", name: COPY.faces.limited, faces: codes };
  // After the server's popular and new listings, before the other categories (#1918).
  const at = regular.categories.findIndex((c) => !LEADING.includes(c.code));
  const categories = [...regular.categories];
  categories.splice(at === -1 ? categories.length : at, 0, category);
  return { faces: [...eligible, ...regular.faces], row: [...codes, ...regular.row], categories, offeredLimited };
}

/** The codes of the popular and the new listings, the server's own categories it puts first (docs/api/card-proof/faces.md). */
const LEADING = ["popular", "new-listings"];

/** The line under a limited face's name, with its own limit (design/copy/faces.md); null for any other face. */
export function limitedBadge(face: FaceItem | undefined): string | null {
  return face?.maxOrdinal === undefined ? null : fill(COPY.faces.limited_badge, { limit: thousands(face.maxOrdinal) });
}

/** The button to the page of faces, with how many this card can choose; without the number when the limited list could not be read. */
export function allFacesLabel(list: FaceChoices): string {
  return list.offeredLimited === null ? COPY.faces.all_uncounted : fill(COPY.faces.all, { count: thousands(list.faces.length) });
}

/** The first category of a linked face, if it is still in the list. */
export function categoryOfFace(list: FaceList, code: string): number | null {
  const category = list.categories.findIndex((c) => c.faces.includes(code));
  return category === -1 ? null : category;
}

/**
 * What to warn before changing away from the card's current face (#1690).
 * If the limited list failed, an absent face might still be offered there.
 */
export function currentFaceWarning(list: FaceChoices | null | "unavailable", current: CardFace | null | undefined): "stopped" | "unknown" | null {
  if (list === null || list === "unavailable" || !current || list.faces.some((f) => f.code === current.code)) return null;
  if (list.offeredLimited === null) return "unknown";
  return list.offeredLimited.includes(current.code) ? null : "stopped";
}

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
  onHidden?: (page: CardPage) => void;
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
  /** The face only previewed, on the page of faces, other than the card's; null when there is none. */
  previewed: string | null = null;
  /** What the screen shows changed. The screen that is up sets it, and `notChosen`. */
  changed: () => void = () => undefined;
  notChosen: (why: NotChosen) => void = () => undefined;

  private readonly o: FaceChoosingOptions;
  private permit: string | null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The request on its way, until it is over. */
  private sending: Promise<void> | null = null;
  /** Why the last request failed, while the server has not said which face it has since. */
  private unsure: NotChosen | null = null;
  private failures = 0;
  private hidden = false;

  get stopped(): boolean {
    return this.hidden;
  }

  constructor(o: FaceChoosingOptions) {
    this.o = o;
    this.permit = o.permit;
    this.version = o.version;
  }

  /** A stop also applies when a failed choice prompts another lookup. */
  private async readPage(): Promise<CardPage | null> {
    const page = await this.o.cardPage().catch(() => null);
    if (page?.displayStop) {
      this.hidden = true;
      this.letGo();
      this.previewed = null;
      this.current = null;
      this.version = null;
      this.permit = null;
      this.unsure = null;
      this.o.onHidden?.(page);
    }
    return page;
  }

  /** The card's face now, asked of the server once, as the screen comes up. */
  async load(): Promise<CardPage | null> {
    const page = await this.readPage();
    // A face chosen meanwhile is newer than this answer.
    if (this.current == null) this.current = page?.face ?? null;
    return page;
  }

  /** The code of the face to show: the one pressed, or the card's; null for the one the server draws itself. */
  get shown(): string | null {
    return this.previewed ?? this.picked ?? this.current?.code ?? null;
  }

  /** A face pressed is not the card's yet. */
  get pending(): boolean {
    return this.picked !== null || this.sending !== null;
  }

  /** The server has the face shown, and `version` is its link preview's. */
  get settled(): boolean {
    return !this.pending && this.unsure === null;
  }

  /** The face `code` pressed: it is the one chosen. */
  pick(code: string): void {
    this.letGo();
    if (this.settled && code === this.current?.code) return this.changed();
    if (this.permit === null) this.fail("expired");
    else {
      this.picked = code;
      this.wait();
    }
    this.changed();
  }

  /** On the page of faces, the face `code` pressed: only shown. The card's own, or null (the page is left): the card as it is. */
  preview(code: string | null): void {
    this.previewed = code === this.current?.code ? null : code;
    this.changed();
  }

  /** The page's button: the face previewed is the one chosen, to be sent (`settle`). False when the permit is over: `notChosen` was told. */
  use(): boolean {
    const code = this.previewed;
    this.previewed = null;
    if (this.permit === null) this.fail("expired");
    else this.picked = code;
    this.changed();
    return this.permit !== null;
  }

  /** Sends what is left to send, at once, and waits until the server has the face shown. False when it did not become the card's: `notChosen` was told why. */
  async settle(): Promise<boolean> {
    const before = this.failures;
    while (!this.settled && this.failures === before) await (this.sending ?? this.send());
    return !this.hidden && this.failures === before;
  }

  /** The page is being left: the face pressed is sent now. */
  leaving(): void {
    if (this.picked !== null && this.sending === null) void this.send();
  }

  private wait(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void (this.sending ?? this.send()), QUIET_MS);
  }

  /** No face pressed is left to send. */
  private letGo(): void {
    clearTimeout(this.timer);
    this.picked = null;
  }

  private fail(why: NotChosen): void {
    this.failures++;
    this.letGo();
    this.notChosen(why);
  }

  private send(): Promise<void> {
    clearTimeout(this.timer);
    const code = this.picked;
    this.sending = (code === null ? this.askAgain() : this.sendPicked(code)).finally(() => {
      this.sending = null;
      // Pressed while this one was on its way: the card's again, or the next to send.
      if (this.unsure === null && this.picked === this.current?.code) this.letGo();
      if (this.picked !== null) this.wait();
      this.changed();
    });
    return this.sending;
  }

  private async sendPicked(code: string): Promise<void> {
    try {
      const version = await this.o.choose(this.permit!, code);
      if (this.hidden) return;
      this.version = version;
      this.current = this.o.faceOf(code);
      this.unsure = null;
    } catch (e) {
      if (this.hidden) return;
      const why = this.o.failureOf(e);
      if (why.code === "permit_expired" || why.code === "permit_unknown") {
        this.permit = null;
        return this.fail("expired");
      }
      this.unsure = why;
      await this.askCard();
      // It was carried out after all, or another was pressed since: nothing to tell.
      if (this.picked === code && (this.unsure !== null || this.current?.code !== code)) this.fail(why);
    }
  }

  /** Nothing to send, but the server has not said which face it has. Another than the one shown: the card is that one, and nothing goes on with it unseen. */
  private async askAgain(): Promise<void> {
    const why = this.unsure!;
    const shown = this.shown;
    await this.askCard();
    if (this.picked === null && (this.unsure !== null || this.shown !== shown)) this.fail(why);
  }

  /** The face the server has, and its version, if it says. */
  private async askCard(): Promise<void> {
    const page = await this.readPage();
    if (page === null || this.hidden) return;
    this.current = page.face;
    this.version = page.cardImageVersion;
    this.unsure = null;
  }
}
