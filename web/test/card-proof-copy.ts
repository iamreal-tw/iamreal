// design/copy/card-proof.md is an index (#1093): its opening, and one heading
// and one line for each file of design/copy/card-proof/. The whole document,
// as the tests that hold the screens against it read it, is the opening and
// those files in the index's order.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const COPY_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "design", "copy");

/** The opening of card-proof.md and the files its index links to, in the index's order, with the empty line that was between two sections. */
export function cardProofCopy(): string {
  const [opening, ...entries] = readFileSync(join(COPY_DIR, "card-proof.md"), "utf8").split(/^(?=#{2,3} )/m);
  assert.ok(entries.length >= 10, `card-proof.md: ${entries.length} entries of the index found`);
  const files = entries.map((entry) => {
    const links = [...entry.matchAll(/\]\((card-proof\/[a-z0-9-]+\.md)\)/g)].map((m) => m[1]!);
    assert.equal(links.length, 1, `card-proof.md, ${entry.split("\n")[0]}: one link to a file of card-proof/`);
    return readFileSync(join(COPY_DIR, links[0]!), "utf8");
  });
  return opening + files.join("\n");
}
