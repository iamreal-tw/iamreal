// The declaration code (spec/declaration-code.md): the 31 bytes the card
// signs the second time. It states the card's whole list of accounts, one
// account at most on each platform, in ascending order of the platform ID.
import { asciiBytes, sha256Hex, sha256 } from "./bytes.ts";
import { decodeBase32Strict, encodeBase32 } from "./base32.ts";

/** One account of a record's list (spec/record.md, "The account list"). */
export interface Account {
  readonly platform: string;
  readonly username: string;
}

export interface SaltedAccount extends Account {
  readonly salt: string;
}

export interface RedactedAccount {
  readonly platform: string;
  readonly commitment: string;
}

export type PublishedAccount = SaltedAccount | RedactedAccount;

export function validCommitment(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && /^[0-9a-f]+$/.test(value);
}

export function validSalt(salt: unknown): salt is string {
  return typeof salt === "string" && decodeBase32Strict(salt, 16) !== null;
}

export async function accountCommitment(account: PublishedAccount): Promise<string> {
  if ("commitment" in account) {
    if (!validCommitment(account.commitment)) throw new Error("invalid account commitment");
    return account.commitment;
  }
  if (!validSalt(account.salt)) throw new Error("invalid account salt");
  return sha256Hex(new TextEncoder().encode(`iamreal-account-v1\n${account.platform}:${account.username}\n${account.salt}`));
}

export async function declarationPreimage(scopeString: string, accounts: readonly PublishedAccount[], challenge: string): Promise<Uint8Array> {
  for (const part of [scopeString, challenge, ...accounts.flatMap((a) => ("username" in a ? [a.platform, a.username] : [a.platform]))]) {
    if (part.includes("\n")) throw new Error("a line of the preimage contains LF");
  }
  for (const [i, a] of accounts.entries()) {
    if (a.platform.includes(":")) throw new Error("a platform ID contains ':'");
    if (i > 0 && !(accounts[i - 1]!.platform < a.platform)) throw new Error("the list is not in ascending order of platform");
  }
  const lines = await Promise.all(accounts.map(async (a) => `${a.platform}:${await accountCommitment(a)}`));
  const text = ["iamreal-declaration-v1", scopeString, ...lines, challenge].join("\n");
  return new TextEncoder().encode(text);
}

/** "D" followed by the first 30 base32 characters of SHA-256(preimage): 31 ASCII bytes. */
export async function declarationCode(scopeString: string, accounts: readonly PublishedAccount[], challenge: string): Promise<Uint8Array> {
  const digest = await sha256(await declarationPreimage(scopeString, accounts, challenge));
  return asciiBytes("D" + encodeBase32(digest).slice(0, 30));
}
