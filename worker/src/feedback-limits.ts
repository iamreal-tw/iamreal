// The longest text of a feedback (ADR-0041): in a module of its own, with
// nothing of the Workers runtime, so that the feedback page's script
// (scripts/site-files.ts, `feedbackScript`) is written with the number the
// back end checks (feedback.ts) and the page shows (pages/feedback.ts).

/** The longest text, in characters (Unicode code points): ADR-0041's 4,000. */
export const MESSAGE_MOST = 4000;
