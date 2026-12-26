/**
 * Whether a call to an object was turned away because the object is
 * overloaded: Cloudflare sets `overloaded` on such an error, and
 * says not to retry it at once
 * (https://developers.cloudflare.com/durable-objects/best-practices/error-handling/).
 * When it is the proof log's, the API answers `503` `busy` and a page answers the page of too many
 * people (ADR-0026, "Durable Object 撐不住時").
 */
export function isOverloaded(e: unknown): boolean {
  for (let x: unknown = e, depth = 0; typeof x === "object" && x !== null && depth < 4; x = (x as { cause?: unknown }).cause, depth++) {
    if ((x as { overloaded?: unknown }).overloaded === true) return true;
  }
  return false;
}
