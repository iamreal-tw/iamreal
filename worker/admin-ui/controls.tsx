// How the admin's pages draw the shared controls (design/ui) where the admin
// differs from them: one place, so that the pages agree.

/** A text box or a select of the admin: 34 pixels high, as large as a finger in the narrow layout. */
export const TOOL = "h-[34px] text-sm max-narrow:h-(--min-target) max-narrow:text-base";
/** A button that saves nothing: the shared Button's quiet one in an ink frame, as the admin's links to a page with a form are (style.ts, `.press`). */
export const PRESS = "border-foreground font-bold";
/** A button that cannot be pressed yet, as the admin draws one: grey words on the soft grey in a grey frame, not a faded red. */
export const WAITING = "disabled:border disabled:border-line disabled:bg-accent disabled:text-muted-foreground disabled:opacity-100";
/** A button of the arrangement editor and the settings beside it: the shared Button's quiet one, in bold as the editor's buttons were, grey while it cannot be pressed. */
export const QUIET = { type: "button", variant: "outline", size: "sm", className: WAITING + " font-bold" } as const;
