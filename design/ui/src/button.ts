// A button of the three sites (design/DESIGN.md, 元件): shadcn/ui's Button
// (README.md), in the sites' colours. It has none of shadcn's focus classes:
// a button keeps the sites' 3px ink frame (design/DESIGN.md, 無障礙).
import { type ButtonHTMLAttributes, type ReactElement, createElement } from "react";
import { cn } from "./cn.ts";

const BASE = "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-ui font-bold cursor-pointer disabled:pointer-events-none disabled:opacity-50";

/** What it looks like: secondary is a frame of ink on white. */
const VARIANTS = {
  secondary: "border-2 border-foreground bg-background text-foreground hover:bg-accent",
} as const;

/** How large: default is the sites' 48 pixels high. */
const SIZES = {
  default: "min-h-12 px-[26px] text-base",
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: keyof typeof VARIANTS;
  readonly size?: keyof typeof SIZES;
}

export function Button({ variant = "secondary", size = "default", className, ...props }: ButtonProps): ReactElement {
  return createElement("button", { "data-slot": "button", className: cn(BASE, VARIANTS[variant], SIZES[size], className), ...props });
}
