// A button of the three sites (design/DESIGN.md, 元件): shadcn/ui's Button
// (README.md), in the sites' colours. It has none of shadcn's focus classes:
// a button keeps the sites' 3px ink frame (design/DESIGN.md, 無障礙).
import { type VariantProps, cva } from "class-variance-authority";
import { type ButtonHTMLAttributes, type ReactElement, createElement } from "react";
import { cn } from "./cn.ts";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-ui font-bold cursor-pointer disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      /** What it looks like: secondary is a frame of ink on white. */
      variant: {
        secondary: "border-2 border-foreground bg-background text-foreground hover:bg-accent",
      },
      /** How large: default is the sites' 48 pixels high. */
      size: {
        default: "min-h-12 px-[26px] text-base",
      },
    },
    defaultVariants: { variant: "secondary", size: "default" },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ variant, size, className, ...props }: ButtonProps): ReactElement {
  return createElement("button", { "data-slot": "button", className: cn(buttonVariants({ variant, size }), className), ...props });
}
