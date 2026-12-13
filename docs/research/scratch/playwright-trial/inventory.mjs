import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { STUDIO_DESKTOP_WIDTHS, expectedScreens } from "../../../../web/test/screen-list.ts";

export const widths = STUDIO_DESKTOP_WIDTHS;
assert.deepEqual(widths, [1024, 1440, 1920]);
export const file = w => "studio-upload-selection-" + w + ".png";

export function inventory(screens) {
  const expected = expectedScreens("studio").filter(f => f.startsWith("studio-upload-selection-")).sort();
  assert.deepEqual(expected, widths.map(file).sort());
  assert.deepEqual(readdirSync(screens).sort(), expected);
}
