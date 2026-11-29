// The limits of a feedback (ADR-0041): in a module of its own, with nothing
// of the Workers runtime, so that the feedback page's script
// (scripts/site-files.ts, `feedbackScript`) is written with the numbers the
// back end checks (feedback.ts) and the page shows (pages/feedback.ts).

/** The longest text, in characters (Unicode code points): ADR-0041's 4,000. */
export const MESSAGE_MOST = 4000;

/** The most screenshots one feedback may have: ADR-0041's three. */
export const SCREENSHOTS_MOST = 3;

/** The largest screenshot, in bytes: ADR-0041's 1 MB, as 1 MiB. The back end refuses a feedback with one larger. */
export const SCREENSHOT_MOST_BYTES = 1024 * 1024;

/**
 * The longest side of a screenshot as the page sends it, in pixels: ADR-0041's
 * 2,000. The page makes it so; the back end does not decode an image to check.
 */
export const SCREENSHOT_LONG_SIDE = 2000;
