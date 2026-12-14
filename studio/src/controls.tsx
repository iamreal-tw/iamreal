// The classes of the shared components' buttons (design/ui) for the studio's
// pages written with `html`, and of the popover a designer confirms a change
// in before it is sent (a native popover, no script): the works wall
// (deleting a draft) and the page of a listed work (stopping or resuming its
// offering) share it. They are here, in a .tsx file, so that the studio's
// Tailwind build (scripts/ui-assets.ts) finds them.
import { buttonVariants } from "iamreal-ui/button.tsx";
import { cn } from "iamreal-ui/cn.ts";

/** The popover: a white panel with a thin frame over the dimmed page. */
export const CONFIRM_POPOVER = "w-[min(360px,90vw)] rounded-md border border-line bg-background p-6 text-foreground backdrop:bg-foreground/36";

/** Its form: the buttons at the end of a line. */
export const CONFIRM_FORM = "flex flex-wrap justify-end gap-3";

/** A quiet button: opening the popover, cancelling. */
export const QUIET_BUTTON = buttonVariants({ variant: "outline", size: "sm" });

/** The button that sends the change. */
export const CONFIRM_BUTTON = buttonVariants({ size: "sm" });

/** The button that sends a form of a page, as the account forms' (account-forms.tsx, `Submit`). */
export const SUBMIT_BUTTON = cn(buttonVariants({ size: "sm" }), "mt-3 min-h-9 text-[length:inherit] max-narrow:min-h-(--min-target)");
