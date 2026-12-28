// A press only previews a face. Only confirming the preview sends card-face.
import { type CardFace, type CardPage, type FaceItem, type FaceList, type requestFaces, type requestLimitedFaces, ServerError } from "../api.ts";
import { COPY, fill, thousands } from "./copy.ts";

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
  return { faces: [...eligible, ...regular.faces], categories, offeredLimited };
}

/** The codes of the popular and the new listings, the server's own categories it puts first (docs/api/card-proof/faces.md). */
const LEADING = ["popular", "new-listings"];

/** The line under a limited face's name, with its own limit (design/copy/faces.md); null for any other face. */
export function limitedBadge(face: FaceItem | undefined): string | null {
  return face?.maxOrdinal === undefined ? null : fill(COPY.faces.limited_badge, { limit: thousands(face.maxOrdinal) });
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
  /** The face only previewed, on the page of faces, other than the card's; null when there is none. */
  previewed: string | null = null;
  /** What the screen shows changed. The screen that is up sets it, and `notChosen`. */
  changed: () => void = () => undefined;
  notChosen: (why: NotChosen) => void = () => undefined;

  private readonly o: FaceChoosingOptions;
  private permit: string | null;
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
      this.previewed = null;
      this.current = null;
      this.version = null;
      this.permit = null;
      this.o.onHidden?.(page);
    }
    return page;
  }

  /** The card's face now, asked of the server once, as the screen comes up. */
  async load(): Promise<CardPage | null> {
    const page = await this.readPage();
    this.current = page?.face ?? null;
    return page;
  }

  get shown(): string | null {
    return this.previewed ?? this.current?.code ?? null;
  }

  /** On the page of faces, the face `code` pressed: only shown. The card's own, or null (the page is left): the card as it is. */
  preview(code: string | null): void {
    this.previewed = code === this.current?.code ? null : code;
    this.changed();
  }

  /** Confirm the preview once. A lost response can still mean the server changed the face. */
  async use(): Promise<boolean> {
    const code = this.previewed;
    if (code === null) return true;
    if (this.permit === null) return this.fail("expired");
    try {
      const version = await this.o.choose(this.permit, code);
      this.current = this.o.faceOf(code);
      this.version = version;
    } catch (e) {
      const why = this.o.failureOf(e);
      if (why.code === "permit_expired" || why.code === "permit_unknown") {
        this.permit = null;
        return this.fail("expired");
      }
      const page = await this.readPage();
      if (this.hidden) return false;
      if (page !== null) this.current = page.face;
      // Without either answer, the old version may no longer describe the card.
      this.version = page?.cardImageVersion ?? null;
      if (page?.face?.code !== code) return this.fail(why);
    }
    this.previewed = null;
    return true;
  }

  private fail(why: NotChosen): false {
    this.previewed = null;
    this.notChosen(why);
    return false;
  }
}
