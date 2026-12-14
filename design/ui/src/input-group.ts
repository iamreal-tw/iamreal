// A text box with a word before it inside the same frame, as the @ before a
// Threads account: shadcn/ui's InputGroup (README.md). The frame is one, the
// group's, and it shows the focus (design/DESIGN.md, 無障礙): a thin grey
// frame, ink when the box has the focus, with a soft grey glow around it.
// A forced-colors mode drops the glow; the group then draws an outline in
// the system's colour instead (outline-hidden), and the box draws none.
import { type HTMLAttributes, type InputHTMLAttributes, type ReactElement, createElement } from "react";
import { cn } from "./cn.ts";

/** The frame around the words and the box. A span, so that it can stand in a <p> or a <label>. */
export function InputGroup({ className, ...props }: HTMLAttributes<HTMLSpanElement>): ReactElement {
  return createElement("span", {
    "data-slot": "input-group",
    className: cn(
      "flex min-h-12 min-w-0 flex-1 items-center rounded-md border border-input bg-background px-3",
      // The focus: the frame turns ink with a glow; in a forced-colors mode, an outline in the system's colour.
      "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-halo focus-within:outline-hidden",
      className,
    ),
    ...props,
  });
}

/** The words before the box, in the muted colour: @. */
export function InputGroupAddon({ className, ...props }: HTMLAttributes<HTMLSpanElement>): ReactElement {
  return createElement("span", { "data-slot": "input-group-addon", className: cn("font-ui text-base text-muted-foreground", className), ...props });
}

/** The box. Its own outline is none: the group's frame shows the focus. */
export function InputGroupInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>): ReactElement {
  return createElement("input", {
    "data-slot": "input-group-control",
    className: cn("min-w-0 flex-1 border-0 bg-transparent px-1 py-2 font-ui text-base text-foreground focus-visible:outline-none", className),
    ...props,
  });
}
