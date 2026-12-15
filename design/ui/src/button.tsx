// A button of the three sites (design/DESIGN.md, 元件): shadcn/ui's Button
// (README.md), in the sites' colours. It has none of shadcn's focus classes:
// a button keeps the sites' 3px ink frame (design/DESIGN.md, 無障礙).
// `buttonVariants` gives the same classes to a link (`<a>`): each variant
// sets its own colour on hover and takes off a link's underline, so that a
// page's rules for links do not show through. `asChild` puts them on the
// element it wraps instead, as shadcn/ui's does (Radix's Slot).
import { Slot } from "@radix-ui/react-slot";
import { type VariantProps, cva } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "./cn.ts";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-ui cursor-pointer disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        /** The main button: raspberry red, white words (pages.css, .button). */
        default: "border-0 bg-primary text-primary-foreground font-bold no-underline hover:bg-primary-hover hover:text-primary-foreground",
        /** A second button: white, ink words in bold, a 1px frame of the text boxes' grey (--color-input), not heavier than a box beside it. While it waits (aria-disabled), a lighter frame and grey words. */
        secondary: "border border-input bg-background text-foreground font-bold no-underline hover:bg-accent hover:text-foreground aria-disabled:border-line aria-disabled:bg-background aria-disabled:text-muted-foreground aria-disabled:cursor-default",
        /** A quiet button of a tool: the second button's frame (--color-input), ink words not in bold (the admin's 關閉, 再試一次). */
        outline: "border border-input bg-background text-foreground font-normal no-underline hover:bg-accent hover:text-foreground",
        /** A quiet word under the buttons, underlined (the card proof page's 取消 and the like, web/src/ui/app.tsx); with the size text. */
        link: "border-0 bg-transparent text-muted-foreground font-normal underline underline-offset-3 hover:text-muted-foreground",
      },
      size: {
        /** 48 pixels high: 查, 更多. */
        default: "min-h-12 px-[26px] py-0 text-base leading-[normal]",
        /** A tool's, the admin's: 34 pixels high, as large as a finger in the narrow layout (design/DESIGN.md, 無障礙). */
        sm: "min-h-[34px] max-narrow:min-h-(--min-target) px-3.5 py-0 text-sm leading-[normal]",
        /** 56 pixels high: a main button of a page (pages.css, .button). */
        lg: "min-h-(--button-height) px-6 py-0 text-[17px] leading-[1.3]",
        /** The large main button of the home page and the pages like it (pages.css, .button.big). */
        xl: "min-h-(--button-height) px-[30px] py-0 text-[18px] leading-[1.3]",
        /** Words only, as large as a finger (--min-target): for link. */
        text: "min-h-(--min-target) p-0 text-[15px] leading-[inherit]",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ variant, size, className, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
