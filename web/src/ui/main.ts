// The card proof page, with MOICA's component as the card on a desktop.
import "./style.css";
// The shared components' utilities (vite.config.ts), after the page's own style sheet.
import "iamreal:ui.css";
import { HipkiCard } from "../card/hipki.ts";
import { endVisitorsVisit, pageCounts, startEngine } from "../index.ts";
import { APP_LINK, COMPONENT_ORIGIN } from "../target.ts";
import { startApp } from "./app.tsx";
import { isPhoneOrTablet } from "./phone-or-tablet.ts";

/** Step timings as performance measures: they stay in this page (for the headless test's measurements). */
const onTiming = (step: string, ms: number): void => {
  try {
    performance.measure(`iamreal:${step}`, { start: performance.now() - ms, duration: ms });
  } catch {
    // Timings are only for measurements.
  }
};

// Only the test site's build includes the report. Do not start a visit,
// count a step or load the prover on this page.
if (import.meta.env.MODE === "testsite" && location.search === "?certificate-format") {
  void import("./certificate-format.tsx");
} else {
  // A visitor's page opened after this one is a new visit (ADR-0039): its visit ID, never read here, is taken away.
  endVisitorsVisit();
  // The page was opened: the first count of a card proof (spec/counts.md, `open`).
  pageCounts().step("open");
  const mobile = isPhoneOrTablet({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    finePointer: matchMedia("(any-pointer: fine)").matches,
  });
  const prover = startEngine((step, ms) => onTiming(`engine_${step}`, ms));
  // Come back to with the browser's back or forward, a page the browser kept whole is loaded again: the beginning, with
  // nothing of the card proof it was on (the PIN, the permit, the faces), and the end of the visit of the page between (above).
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  startApp({ root: document.getElementById("app")!, prover, card: new HipkiCard(COMPONENT_ORIGIN), appLink: APP_LINK, mobile, onTiming });
}
