// Controls the studio's pages share, built from the shared components
// (design/ui): the classes of their buttons for the pages written with `html`,
// the popover a designer confirms a change in before it is sent (a native
// popover, no script), which the works wall (deleting a draft) and the page of
// a listed work (stopping or resuming its offering) share, and the form that
// withdraws a submission, on the wall and in the canvas's list. They are here,
// in a .tsx file, so that the studio's Tailwind build (scripts/ui-assets.ts)
// finds them.
import { Button, buttonVariants } from "iamreal-ui/button.tsx";
import { cn } from "iamreal-ui/cn.ts";
import type { Work } from "./work.ts";
import type { Filter } from "./work-pages.ts";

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

/** A work in review can be withdrawn, even at phone widths. */
export function Withdraw({ work, wallFilter, showDeleteHelp = wallFilter === undefined }: {
  work: Work;
  wallFilter?: Filter;
  showDeleteHelp?: boolean;
}) {
  return <>
    <form method="post" action={`/works/${work.id}/withdraw`}>
      <input type="hidden" name="revision" value={work.revision} />
      {wallFilter === undefined ? null : <input type="hidden" name="state" value={wallFilter} />}
      <Button type="submit" variant="outline" size="sm" autoFocus={wallFilter !== undefined}>撤回</Button>
    </form>
    {showDeleteHelp ? <p className="note">要刪除這件作品，請先撤回，再刪除草稿。</p> : null}
  </>;
}
