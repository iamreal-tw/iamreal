// The codes that are made at random and written in the public list of faces
// (face-list.ts): a face's code when the maintainer gave none (`d-`), a
// series' code (`s-`) and the public number of a designer's account (`a-`,
// #919). Each is its prefix and 8 lowercase letters or digits.
//
// Nothing here touches a binding: the designers' back end is another Worker
// (studio/), which makes the number of an account when the account is made,
// with this same file.

/** The letters and digits of a generated code, and how many of them follow its prefix. */
const GENERATED_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const GENERATED_LENGTH = 8;
/** The largest number of whole runs of GENERATED_ALPHABET in a byte's 256 values, times its length: a byte from there on is not used, so that every character is as likely as another. */
const EVEN_BELOW = Math.floor(256 / GENERATED_ALPHABET.length) * GENERATED_ALPHABET.length;

/** Gives that many random bytes. */
export type Random = (bytes: number) => Uint8Array;

export const fromTheSystem: Random = (bytes) => crypto.getRandomValues(new Uint8Array(bytes));

/** `prefix` and GENERATED_LENGTH letters or digits picked at random. */
export function generated(prefix: string, random: Random): string {
  let made = "";
  while (made.length < GENERATED_LENGTH) {
    for (const byte of random(2 * GENERATED_LENGTH)) {
      if (byte < EVEN_BELOW && made.length < GENERATED_LENGTH) made += GENERATED_ALPHABET[byte % GENERATED_ALPHABET.length];
    }
  }
  return `${prefix}${made}`;
}

/**
 * Who made a face (#919), as the list and its public file say it:
 * OFFICIAL_AUTHOR for the faces that are this project's own, or the public
 * number of a designer's account, which the designers' back end makes when
 * the account is made (`generatedAuthor`): `a-` and 8 lowercase letters or
 * digits, picked at random. Not made from the account's email, and not a
 * count: nothing of the account can be worked out from it, nor how many
 * accounts there are. Every face of one account has the same one, whatever
 * its credit says.
 */
export const OFFICIAL_AUTHOR = "official";
const AUTHOR = /^a-[a-z0-9]{8}$/;
export const isAuthor = (v: unknown): v is string => v === OFFICIAL_AUTHOR || (typeof v === "string" && AUTHOR.test(v));
export const generatedAuthor = (random: Random = fromTheSystem): string => generated("a-", random);
