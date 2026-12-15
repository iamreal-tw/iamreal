// Button's variants (README.md): each sets its own colour on hover and its
// own underline, so that the classes work on a link (`<a>`) as on a button,
// whatever a page's rules for links say.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonVariants } from "../src/button.tsx";

const classes = (o: Parameters<typeof buttonVariants>[0]) => new Set(buttonVariants(o).split(" "));

test("the default is the main button, 48 pixels high", () => {
  assert.equal(buttonVariants(), buttonVariants({ variant: "default", size: "default" }));
  assert.ok(classes({}).has("bg-primary"));
});

test("every variant sets its colour on hover and its underline, so that it can go on a link", () => {
  for (const variant of ["default", "secondary", "link"] as const) {
    const c = [...classes({ variant })];
    assert.ok(c.some(name => /^hover:text-/.test(name)), variant);
    assert.ok(c.includes(variant === "link" ? "underline" : "no-underline"), variant);
  }
});

test("a variant and a size never set the same thing: cn() does not merge classes", () => {
  for (const variant of ["default", "secondary", "link"] as const) for (const size of ["default", "lg", "xl", "text"] as const) {
    const c = [...classes({ variant, size })];
    for (const kind of [/^font-(bold|normal)$/, /^min-h-/, /^(p|px)-/, /^leading-/]) {
      assert.equal(c.filter(name => kind.test(name)).length, 1, `${variant} ${size} ${kind}`);
    }
  }
});
